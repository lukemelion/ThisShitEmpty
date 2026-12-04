(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const elements = {
    authView: $("#auth-view"), appView: $("#app-view"), authForm: $("#auth-form"),
    authHeading: $("#auth-heading"), authCopy: $("#auth-copy"), authSubmit: $("#auth-submit"),
    authSwitch: $("#auth-switch"), switchCopy: $("#switch-copy"), authError: $("#auth-error"),
    nameField: $("#name-field"), suffixField: $("#suffix-field"), usernameHelp: $("#username-help"),
    workspace: $("#workspace"), welcome: $("#welcome-panel"), conversation: $("#conversation-view"),
    content: $("#content-view"), chatHeader: $("#chat-header"), messageList: $("#message-list"),
    messageForm: $("#message-form"), messageInput: $("#message-input"), chatNote: $("#chat-note"),
    conversationList: $("#conversation-list"), toastRegion: $("#toast-region"),
  };
  const state = { user: null, csrf: "", admin: false, authMode: "login", view: "welcome", current: null, contacts: [], conversations: [], groups: [], people: [], unreadCounts: {}, mutedConversations: new Set(), notificationIds: {}, notificationsReady: false, pollTimer: null, unreadTimer: null, pageTitle: "Messages", mobileOpen: false, messagePicker: null };

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  const linkifyText = (value) => {
    const text = String(value ?? "");
    const urlPattern = /https?:\/\/[^\s<>]+|www\.[^\s<>]+|(?<![@\w])(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s<>]*)?/gi;
    let output = "";
    let lastIndex = 0;
    for (const match of text.matchAll(urlPattern)) {
      const rawUrl = match[0];
      let url = rawUrl;
      while (/[.,!?;:]$/.test(url)) url = url.slice(0, -1);
      while (url.endsWith(")") && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) url = url.slice(0, -1);
      while (url.endsWith("]") && (url.match(/\[/g) || []).length < (url.match(/\]/g) || []).length) url = url.slice(0, -1);
      const start = match.index;
      output += escapeHtml(text.slice(lastIndex, start));
      const href = /^https?:\/\//i.test(url) ? url : `https://${url}`;
      let safeUrl = false;
      try {
        const parsed = new URL(href);
        safeUrl = parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {}
      if (safeUrl && url) {
        output += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
      } else {
        output += escapeHtml(url);
      }
      output += escapeHtml(rawUrl.slice(url.length));
      lastIndex = start + rawUrl.length;
    }
    return output + escapeHtml(text.slice(lastIndex));
  };
  const handle = (username) => `@${username}`;
  const initials = (name) => String(name || "?").trim().slice(0, 1).toUpperCase();
  const avatarMarkup = (person, size = "") => {
    const ring = person.hasActiveStory || person.hasStatus;
    const contents = `<span class="avatar ${size}">${person.profileImage ? `<img src="${escapeHtml(person.profileImage)}" alt="">` : escapeHtml(initials(person.displayName))}</span>`;
    return person.available === false
      ? `<span class="profile-avatar">${contents}</span>`
      : `<button type="button" class="profile-avatar${ring ? " has-ring" : ""}" data-profile-id="${escapeHtml(person.id)}" aria-label="View ${escapeHtml(person.displayName)}'s profile">${contents}</button>`;
  };
  const mediaMarkup = (media, className = "feed-media-item") => media.map((item) => item.type === "video"
    ? `<video class="${className}" controls playsinline preload="metadata" src="${escapeHtml(item.data)}"></video>`
    : `<img class="${className}" src="${escapeHtml(item.data)}" alt="Shared photo">`).join("");
  const updateMyAvatar = () => {
    const currentAvatar = $("#my-avatar");
    if (!currentAvatar || !state.user) return;
    if (state.admin) {
      currentAvatar.classList.remove("has-ring");
      currentAvatar.innerHTML = `<span class="avatar avatar-large">${escapeHtml(initials(state.user.displayName))}</span>`;
      currentAvatar.removeAttribute("data-profile-id");
      return;
    }
    currentAvatar.outerHTML = avatarMarkup(state.user, "avatar-large");
    $("#my-avatar").id = "my-avatar";
    $("#my-avatar").setAttribute("aria-label", "View your profile");
  };
  const formatTime = (value) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  };
  const api = async (endpoint, { method = "GET", body } = {}) => {
    const options = { method, headers: { Accept: "application/json" } };
    if (body !== undefined) {
      options.headers["Content-Type"] = "application/json";
      options.headers["X-CSRF-Token"] = state.csrf;
      options.body = JSON.stringify(body);
    }
    const response = await fetch(endpoint, options);
    let data;
    try { data = await response.json(); } catch { throw new Error("The server returned an invalid response."); }
    if (!response.ok) throw new Error(data.error || "Something went wrong.");
    if (data.csrf) state.csrf = data.csrf;
    return data;
  };
  const chatApi = (action, params = {}) => {
    const query = new URLSearchParams({ action, ...params });
    return api(`Chat.php?${query}`);
  };
  const postChat = (action, body = {}) => api(`Chat.php?action=${encodeURIComponent(action)}`, { method: "POST", body });
  const authPost = (action, body = {}) => api(`Signup.php?action=${encodeURIComponent(action)}`, { method: "POST", body });
  const toast = (message) => {
    const node = document.createElement("div");
    node.className = "toast";
    node.textContent = message;
    elements.toastRegion.append(node);
    window.setTimeout(() => node.remove(), 3200);
  };
  const playNotificationSound = () => {
    const sound = $("#notification-sound");
    if (!sound || sound.error) return;
    sound.currentTime = 0;
    sound.play().catch((error) => console.warn("Could not play notify.wav.", error));
  };
  const closeMobileMenu = () => {
    $(".sidebar").classList.remove("open");
    $("#sidebar-scrim").classList.add("hidden");
    state.mobileOpen = false;
  };
  const setTitle = (title, eyebrow = "YOUR INBOX") => {
    state.pageTitle = title;
    $("#page-title").textContent = title;
    $("#top-eyebrow").textContent = eyebrow;
    updateDocumentTitle();
  };
  const updateDocumentTitle = () => {
    const unread = Object.values(state.unreadCounts).reduce((total, count) => total + count, 0);
    document.title = unread > 0 ? `(${unread}) | ${state.pageTitle}` : `${state.pageTitle} | Ping`;
  };
  const refreshUnreadCounts = async () => {
    if (state.admin || !state.user) return;
    const data = await chatApi("unread_counts");
    const nextNotifications = data.notifications || {};
    const nextMuted = new Set(data.mutedConversations || []);
    const hasNewUnmutedMessage = state.notificationsReady && Object.entries(nextNotifications).some(
      ([conversation, messageId]) => messageId !== state.notificationIds[conversation] && !nextMuted.has(conversation)
    );
    if (hasNewUnmutedMessage) {
      playNotificationSound();
    }
    state.notificationIds = nextNotifications;
    state.mutedConversations = nextMuted;
    state.notificationsReady = true;
    state.unreadCounts = data.counts || {};
    if (state.user.statusExpiresAt && Date.parse(state.user.statusExpiresAt) <= Date.now()) {
      state.user.status = "";
      state.user.statusImage = null;
      state.user.statusExpiresAt = null;
      state.user.hasStatus = false;
      updateMyAvatar();
      $("#my-status").textContent = "Set a status";
    }
    elements.conversationList.querySelectorAll(".conversation-item[data-kind='dm']").forEach((item) => {
      const count = state.unreadCounts[item.dataset.id] || 0;
      const badge = $(".unread-badge", item);
      if (count > 0) {
        if (badge) badge.textContent = String(count);
        else item.insertAdjacentHTML("beforeend", `<span class="unread-badge">${count}</span>`);
      } else {
        badge?.remove();
      }
    });
    updateDocumentTitle();
  };
  const showAuth = () => {
    clearInterval(state.pollTimer);
    clearInterval(state.unreadTimer);
    elements.authView.classList.remove("hidden");
    elements.appView.classList.add("hidden");
  };
  const showApp = async () => {
    elements.authView.classList.add("hidden");
    elements.appView.classList.remove("hidden");
    $("#my-name").textContent = state.user.displayName;
    $("#my-handle").textContent = handle(state.user.username);
    $("#my-status").textContent = state.user.status || (state.user.statusImage ? "Photo status" : "Set a status");
    updateMyAvatar();
    $("#admin-link").classList.toggle("hidden", !state.admin);
    document.body.classList.toggle("dark", localStorage.getItem("ping-dark-mode") === "true");
    state.notificationsReady = false;
    state.notificationIds = {};
    state.mutedConversations = new Set();
    state.unreadCounts = {};
    if (!state.admin) {
      await Promise.all([loadContacts(), loadGroups()]);
      const feed = await chatApi("feed");
      state.people = feed.users || [];
      const currentUser = state.people.find((person) => person.id === state.user.id);
      if (currentUser) state.user = { ...state.user, ...currentUser, statusImage: currentUser.hasStatus ? state.user.statusImage ?? null : null };
      updateMyAvatar();
      await refreshUnreadCounts();
      clearInterval(state.unreadTimer);
      state.unreadTimer = window.setInterval(() => refreshUnreadCounts().catch((error) => console.error(error)), 5000);
    }
    await renderConversationList();
    showView("welcome");
  };
  const renderAuthMode = () => {
    const signup = state.authMode === "signup";
    elements.authHeading.textContent = signup ? "Let's get you in." : "A little closer.";
    elements.authCopy.textContent = signup ? "Create your account and find your people." : "Sign in to pick up where your conversations left off.";
    elements.authSubmit.textContent = signup ? "Create account" : "Sign in";
    elements.authSwitch.textContent = signup ? "Sign in" : "Create an account";
    elements.switchCopy.textContent = signup ? "Already have an account?" : "New here?";
    elements.nameField.classList.toggle("hidden", !signup);
    elements.suffixField.classList.toggle("hidden", !signup);
    elements.usernameHelp.textContent = signup ? "Enter the letters before your chosen 3-digit number." : "Enter your full handle, with or without @.";
    const password = $('input[name="password"]', elements.authForm);
    password.autocomplete = signup ? "new-password" : "current-password";
    password.minLength = signup ? 8 : 1;
    elements.authError.textContent = "";
  };
  const showView = async (view) => {
    state.view = view;
    state.current = null;
    clearInterval(state.pollTimer);
    elements.welcome.classList.add("hidden");
    elements.conversation.classList.add("hidden");
    elements.content.classList.add("hidden");
    closeMobileMenu();
    if (view === "welcome") {
      setTitle("Messages");
      elements.welcome.classList.remove("hidden");
      return;
    }
    if (view === "discover") return renderDiscover();
    if (view === "stories") return renderStories();
    if (view === "status") return renderStatus();
    if (view === "global") {
      state.current = { kind: "global", id: "global", name: "Global chat" };
      setTitle("Global chat", "SAY HI TO EVERYONE");
      await openConversation();
      return;
    }
    if (view === "admin") return renderAdmin();
    if (view === "settings") return renderSettings();
    if (view === "about") return renderAbout();
  };
  const loadContacts = async () => {
    const data = await chatApi("contacts");
    state.contacts = data.contacts || [];
  };
  const loadGroups = async () => {
    const data = await chatApi("groups");
    state.groups = data.groups || [];
  };
  const loadConversations = async () => {
    const data = await chatApi("conversations");
    state.conversations = data.conversations || [];
  };
  const renderConversationList = async () => {
    if (state.admin) {
      elements.conversationList.innerHTML = `<p class="muted" style="padding:8px;font-size:11px">Admin account</p>`;
      return;
    }
    await Promise.all([loadContacts(), loadConversations(), loadGroups()]);
    const directMessages = new Map(state.contacts.map((person) => [person.id, {
      kind: "dm", id: person.id, name: person.displayName, username: person.username,
      caption: handle(person.username), available: true, profileImage: person.profileImage,
      hasStatus: person.hasStatus, hasActiveStory: person.hasActiveStory,
      muted: Boolean(person.muted || state.mutedConversations.has(`dm:${person.id}`)),
    }]));
    for (const conversation of state.conversations) {
      directMessages.set(conversation.id, {
        kind: "dm", ...conversation, hasConversation: true, canDeleteForEveryone: true, name: conversation.displayName,
        caption: conversation.available ? handle(conversation.username) : "Account unavailable",
      });
    }
    const conversationOrder = new Map(state.conversations.map((conversation, index) => [conversation.id, index]));
    const items = [
      ...[...directMessages.values()].sort((first, second) => {
        const firstOrder = conversationOrder.get(first.id);
        const secondOrder = conversationOrder.get(second.id);
        if (firstOrder === undefined) return secondOrder === undefined ? 0 : 1;
        if (secondOrder === undefined) return -1;
        return firstOrder - secondOrder;
      }),
      ...state.groups.map((group) => ({
        kind: "group", ...group, caption: `${group.memberCount} people`,
        muted: Boolean(group.muted || state.mutedConversations.has(`group:${group.id}`)),
      })),
    ];
    elements.conversationList.innerHTML = items.length ? items.map((item) => `
      <div class="conversation-item" data-kind="${item.kind}" data-id="${item.id}">
        ${item.kind === "dm" ? avatarMarkup({ ...state.people.find((person) => person.id === item.id), ...item }, "conversation-avatar") : `<span class="avatar">${escapeHtml(initials(item.name))}</span>`}
        <button type="button" class="conversation-open"><span class="item-copy"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.latestMessage || item.caption)}</small></span></button>
        ${item.muted ? `<span class="muted-mark" title="Muted" aria-label="Muted">🔕</span>` : ""}
        ${item.kind === "dm" && state.unreadCounts[item.id] ? `<span class="unread-badge">${state.unreadCounts[item.id]}</span>` : ""}
        <div class="conversation-actions">
          <button type="button" class="conversation-menu-toggle" aria-label="Conversation options" aria-expanded="false">⋯</button>
          <div class="conversation-menu hidden">
            <button type="button" data-conversation-action="mute">${item.muted ? "Unmute" : "Mute"}</button>
            <button type="button" data-conversation-action="hide">${item.kind === "group" ? "Leave group" : "Hide for me"}</button>
            ${item.kind === "dm" && item.hasConversation || item.kind === "group" && item.isOwner
              ? `<button type="button" class="danger-action" data-conversation-action="delete-everyone">Delete for everyone</button>` : ""}
          </div>
        </div>
        ${item.kind === "group" ? `<span class="item-kind">GROUP</span>` : ""}
      </div>`).join("") : `<p class="muted" style="padding:8px;font-size:11px">Your conversations will show up here.</p>`;
    elements.conversationList.querySelectorAll(".conversation-item").forEach((button) => {
      button.querySelector(".conversation-open").addEventListener("click", () => {
        const item = items.find((entry) => entry.id === button.dataset.id);
        openItem(item);
      });
      const menuToggle = $(".conversation-menu-toggle", button);
      const menu = $(".conversation-menu", button);
      menuToggle.addEventListener("click", (event) => {
        event.stopPropagation();
        elements.conversationList.querySelectorAll(".conversation-menu").forEach((otherMenu) => {
          if (otherMenu !== menu) {
            otherMenu.classList.add("hidden");
            $(".conversation-menu-toggle", otherMenu.parentElement).setAttribute("aria-expanded", "false");
          }
        });
        const opening = menu.classList.contains("hidden");
        menu.classList.toggle("hidden", !opening);
        menuToggle.setAttribute("aria-expanded", String(opening));
      });
      menu.querySelectorAll("[data-conversation-action]").forEach((action) => action.addEventListener("click", async (event) => {
        event.stopPropagation();
        const item = items.find((entry) => entry.id === button.dataset.id);
        try {
          await manageConversation(item, action.dataset.conversationAction);
        } catch (error) {
          toast(error.message);
        }
      }));
    });
  };
  const manageConversation = async (item, action) => {
    if (action === "mute") {
      const muted = !item.muted;
      const data = await postChat("mute_conversation", { kind: item.kind, id: item.id, muted });
      item.muted = data.muted;
      const muteKey = `${item.kind}:${item.id}`;
      if (data.muted) state.mutedConversations.add(muteKey);
      else state.mutedConversations.delete(muteKey);
      if (state.current?.kind === item.kind && state.current.id === item.id) {
        state.current.muted = data.muted;
        const muteButton = $("#mute-button");
        if (muteButton) {
          muteButton.textContent = data.muted ? "🔕" : "🔔";
          muteButton.title = data.muted ? "Unmute this chat" : "Mute this chat";
          muteButton.setAttribute("aria-label", muteButton.title);
        }
      }
      await renderConversationList();
      $(`.conversation-item[data-id="${CSS.escape(item.id)}"]`)?.classList.add("active");
      toast(data.muted ? "Chat muted." : "Chat unmuted.");
      return;
    }

    const deleteForEveryone = action === "delete-everyone";
    const subject = item.kind === "group" ? `group “${item.name}”` : `conversation with ${item.name}`;
    const prompt = deleteForEveryone
      ? `Permanently delete this ${subject} for everyone? This cannot be undone.`
      : item.kind === "group" ? `Leave ${subject}? It will be removed from your chats.`
        : `Hide this ${subject} from your chats? Other people will keep their history.`;
    if (!confirm(prompt)) return;
    await postChat("delete_conversation", {
      kind: item.kind,
      id: item.id,
      scope: deleteForEveryone ? "everyone" : "me",
    });
    state.mutedConversations.delete(`${item.kind}:${item.id}`);
    if (item.kind === "dm") {
      delete state.unreadCounts[item.id];
      updateDocumentTitle();
    }
    const isCurrent = state.current?.kind === item.kind && state.current.id === item.id;
    await renderConversationList();
    if (isCurrent) showView("welcome");
    toast(deleteForEveryone ? "Conversation deleted for everyone." : item.kind === "group" ? "You left the group." : "Conversation hidden.");
  };
  const openItem = async (item) => {
    if (!item) return;
    state.messagePicker?.clear();
    state.current = item;
    state.view = "conversation";
    clearInterval(state.pollTimer);
    setTitle(item.name, item.kind === "dm" ? handle(item.username).toUpperCase() : item.kind === "global" ? "SAY HI TO EVERYONE" : "GROUP CHAT");
    await openConversation();
    await renderConversationList();
    const active = $(`.conversation-item[data-id="${CSS.escape(item.id)}"]`);
    if (active) active.classList.add("active");
  };
  const openConversation = async () => {
    elements.welcome.classList.add("hidden");
    elements.content.classList.add("hidden");
    elements.conversation.classList.remove("hidden");
    if (!state.messagePicker) {
      state.messagePicker = setupMediaPicker({
        inputId: "message-media-input",
        dropId: "message-media-drop",
        previewId: "message-media-preview",
        maxFiles: 5,
      });
    }
    const muteKey = `${state.current.kind}:${state.current.id}`;
    const muted = state.mutedConversations.has(muteKey) || Boolean(state.current.muted);
    elements.chatHeader.innerHTML = `
      ${state.current.kind === "dm" ? avatarMarkup(state.people.find((person) => person.id === state.current.id) || { ...state.current, hasStatus: false, hasActiveStory: false }) : `<span class="avatar">${escapeHtml(initials(state.current.name))}</span>`}
      <div class="header-copy"><strong>${escapeHtml(state.current.name)}</strong><small>${escapeHtml(state.current.caption || (state.current.kind === "global" ? "Messages are visible to everyone." : ""))}</small></div>
      ${!state.admin ? `<div class="header-actions"><button class="icon-button" id="mute-button" title="${muted ? "Unmute this chat" : "Mute this chat"}" aria-label="${muted ? "Unmute this chat" : "Mute this chat"}">${muted ? "🔕" : "🔔"}</button>${state.current.kind === "dm" && state.current.available !== false ? `<button class="icon-button" id="block-button" title="Block this person" aria-label="Block this person">⊘</button>` : ""}</div>` : ""}`;
    elements.messageForm.classList.toggle("hidden", state.current.kind === "dm" && state.current.available === false);
    elements.messageInput.disabled = state.current.kind === "dm" && state.current.available === false;
    elements.chatNote.textContent = state.current.kind === "global" ? "Be kind. Keep personal information private."
      : state.current.kind === "dm" && state.current.available === false ? "This account is no longer available. This conversation is read-only." : "";
    $("#mute-button")?.addEventListener("click", async () => {
      try {
        await manageConversation(state.current, "mute");
      } catch (error) {
        toast(error.message);
      }
    });
    $("#block-button")?.addEventListener("click", async () => {
      if (!confirm(`Block ${state.current.name}? They won't be able to message you.`)) return;
      try {
        await postChat("block_user", { userId: state.current.id });
        toast("Person blocked.");
        await renderConversationList();
        showView("welcome");
      } catch (error) { toast(error.message); }
    });
    await refreshMessages();
    state.pollTimer = window.setInterval(() => refreshMessages().catch((error) => console.error(error)), 2500);
  };
  const refreshMessages = async () => {
    if (!state.current) return;
    let data;
    if (state.current.kind === "dm") data = await chatApi("dm_history", { userId: state.current.id });
    else if (state.current.kind === "group") data = await chatApi("group_history", { groupId: state.current.id });
    else data = await chatApi("global_history");
    const messages = data.messages || [];
    elements.messageList.innerHTML = messages.length ? messages.map((message) => {
      const mine = message.userId === state.user.id;
      const author = state.current.kind === "dm" ? "" : `<span class="message-author">${escapeHtml(message.displayName)} · ${escapeHtml(handle(message.username))}</span>`;
      const receipt = mine && state.current.kind === "dm" ? `<span class="message-receipt">${(message.seenBy || []).includes(state.current.id) ? "Seen" : "Sent"}</span>` : "";
      const text = message.text ? linkifyText(message.text) : "";
      const media = mediaMarkup(message.media || [], "message-media-item");
      return `<article class="message-row${mine ? " mine" : ""}">${author}<div class="message-bubble">${text}${media ? `<div class="message-media">${media}</div>` : ""}</div><div class="message-meta"><time class="message-time">${escapeHtml(formatTime(message.createdAt))}</time>${receipt}</div></article>`;
    }).join("") : `<p class="empty-messages">No messages yet. Say hello!</p>`;
    elements.messageList.scrollTop = elements.messageList.scrollHeight;
    if (state.current.kind === "dm") await refreshUnreadCounts();
  };
  const renderDiscover = async (query = "") => {
    setTitle("Find people", "YOUR SCHOOL, YOUR CIRCLE");
    elements.content.classList.remove("hidden");
    elements.content.innerHTML = `
      <div class="content-heading"><div><h3>Find your people</h3><p>Search handles and add people to your chats.</p></div><button class="button button-yellow" id="create-group-button">＋ Group</button></div>
      <input class="search-input" id="people-search" type="search" placeholder="Search a name or @handle..." value="${escapeHtml(query)}" autocomplete="off" aria-label="Search people">
      <div class="people-list" id="people-list"></div>`;
    const search = $("#people-search");
    $("#create-group-button").addEventListener("click", createGroup);
    let debounce;
    const runSearch = async () => {
      try {
        const data = await chatApi("users", { q: search.value.trim() });
        $("#people-list").innerHTML = data.users.length ? data.users.map((person) => `
          <article class="person-row">
            ${avatarMarkup(person)}
            <div class="person-copy"><strong>${escapeHtml(person.displayName)}</strong><small>${escapeHtml(handle(person.username))}${person.status ? ` · ${escapeHtml(person.status)}` : person.hasStatus ? " · Status update" : ""}</small></div>
            <button class="button ${person.isContact ? "button-dark" : "button-yellow"}" data-user="${person.id}" ${person.isContact ? "disabled" : ""}>${person.isContact ? "Added" : "Add"}</button>
          </article>`).join("") : `<p class="muted">No people found. Try another search.</p>`;
        $("#people-list").querySelectorAll("button[data-user]").forEach((button) => button.addEventListener("click", async () => {
          const person = data.users.find((item) => item.id === button.dataset.user);
          try {
            await postChat("add_contact", { username: person.username });
            toast(`${person.displayName} added to your chats.`);
            await renderDiscover(search.value.trim());
            await renderConversationList();
          } catch (error) { toast(error.message); }
        }));
      } catch (error) { toast(error.message); }
    };
    search.addEventListener("input", () => {
      clearTimeout(debounce);
      debounce = setTimeout(runSearch, 180);
    });
    await runSearch();
    search.focus();
  };
  const audienceSelectMarkup = (name, selected = "public") => `
    <label class="audience-select">Who can see this?
      <select name="${name}">
        <option value="public"${selected === "public" ? " selected" : ""}>Everyone</option>
        <option value="contacts"${selected === "contacts" ? " selected" : ""}>My contacts</option>
      </select>
    </label>`;
  const renderStories = async () => {
    setTitle("Stories", "LITTLE LIFE UPDATES");
    elements.content.classList.remove("hidden");
    elements.content.innerHTML = `
      <div class="content-heading"><div><h3>Stories &amp; posts</h3><p>Catch up with your people and share a moment.</p></div></div>
      <section class="story-strip" id="story-strip" aria-label="Stories and create actions"></section>
      <div id="composer-shelf" hidden>
        <form class="feed-composer" id="story-form" hidden>
          <div class="composer-title"><strong>Add to your story</strong><small>Stories disappear after 24 hours.</small></div>
          <textarea name="text" maxlength="280" placeholder="Add a caption to your story (optional)"></textarea>
          ${mediaPickerMarkup("story-feed-media", 5)}
          ${audienceSelectMarkup("visibility")}
          <button class="button button-yellow">Share story</button>
        </form>
        <form class="feed-composer" id="post-form" hidden>
          <div class="composer-title"><strong>Make a post</strong><small>Share an update with everyone.</small></div>
          <textarea name="text" maxlength="1000" placeholder="What's on your mind?"></textarea>
          ${mediaPickerMarkup("post-feed-media", 5)}
          ${audienceSelectMarkup("visibility")}
          <button class="button button-dark">Publish post</button>
        </form>
      </div>
      <section class="feed-posts" id="feed-posts"></section>`;
    const storyPicker = setupMediaPicker({ inputId: "story-feed-media-input", dropId: "story-feed-media-drop", previewId: "story-feed-media-preview", maxFiles: 5 });
    const postPicker = setupMediaPicker({ inputId: "post-feed-media-input", dropId: "post-feed-media-drop", previewId: "post-feed-media-preview", maxFiles: 5 });
    const refresh = async () => {
      const [feed, storyData] = await Promise.all([chatApi("feed"), chatApi("stories")]);
      state.people = feed.users || [];
      const currentUser = state.people.find((person) => person.id === state.user.id);
      if (currentUser) state.user = { ...state.user, ...currentUser, statusImage: currentUser.hasStatus ? state.user.statusImage ?? null : null };
      updateMyAvatar();
      const stories = storyData.stories || [];
      const storyAuthors = new Set(stories.map((story) => story.userId));
      const createTile = (kind, label) => `
        <button type="button" class="story-create-card" data-open-composer="${kind}" aria-label="Create ${label.toLowerCase()}">
          <span class="story-create-cover">
            <span class="story-create-photo">${state.user.profileImage ? `<img src="${escapeHtml(state.user.profileImage)}" alt="">` : escapeHtml(initials(state.user.displayName))}</span>
            <span class="story-create-plus" aria-hidden="true">+</span>
          </span>
          <strong>${label}</strong>
        </button>`;
      const storyTile = (story) => {
        const photo = (story.media || []).find((item) => item.type === "image")?.data || story.profileImage;
        const ownStory = story.userId === state.user.id;
        return `<article class="story-tile">
          <button type="button" class="story-tile-open" data-profile-id="${escapeHtml(story.userId)}" aria-label="View ${escapeHtml(story.displayName)}'s story">
            <span class="story-tile-cover">${photo ? `<img src="${escapeHtml(photo)}" alt="">` : `<span>${escapeHtml(initials(story.displayName))}</span>`}</span>
            <span class="story-tile-avatar">${story.profileImage ? `<img src="${escapeHtml(story.profileImage)}" alt="">` : escapeHtml(initials(story.displayName))}</span>
            <strong>${escapeHtml(ownStory ? "Your story" : story.displayName)}</strong>
          </button>
          ${ownStory ? `<button type="button" class="content-delete-button story-delete-button" data-delete-content="story" data-content-id="${escapeHtml(story.id)}" aria-label="Delete story">×</button>` : ""}
        </article>`;
      };
      const statusTiles = state.people
        .filter((person) => person.hasStatus && !storyAuthors.has(person.id))
        .map((person) => storyTile({
          userId: person.id,
          displayName: person.displayName,
          profileImage: person.statusImage || person.profileImage,
          media: [],
        }));
      $("#story-strip").innerHTML = `
        ${createTile("story", "Create story")}
        ${createTile("post", "Create post")}
        ${stories.map(storyTile).join("")}
        ${statusTiles.join("")}`;
      $("#feed-posts").innerHTML = feed.posts.length ? feed.posts.map((post) => `
        <article class="feed-post">
          <header class="feed-post-header">
            ${avatarMarkup(state.people.find((person) => person.id === post.userId) || { ...post, hasActiveStory: false, hasStatus: false })}
            <button type="button" class="feed-post-author profile-post-author" data-profile-id="${escapeHtml(post.userId)}">
              <strong>${escapeHtml(post.displayName)}</strong><small>${escapeHtml(handle(post.username))} · ${escapeHtml(new Date(post.createdAt).toLocaleString())}</small>
            </button>
            ${post.userId === state.user.id ? `<button type="button" class="content-delete-button" data-delete-content="post" data-content-id="${escapeHtml(post.id)}" aria-label="Delete post">Delete</button>` : ""}
          </header>
          ${post.text ? `<p class="feed-post-text">${linkifyText(post.text)}</p>` : ""}
          ${mediaMarkup(post.media || []) ? `<div class="feed-post-media">${mediaMarkup(post.media || [])}</div>` : ""}
          ${interactionPanelMarkup(post, "post")}
        </article>`).join("") : `<p class="feed-empty">No posts yet. Share the first update!</p>`;
      for (const post of feed.posts) {
        const card = $(`.feed-post [data-interaction-panel][data-id="${CSS.escape(post.id)}"]`)?.closest(".feed-post");
        if (card) bindInteractionPanel(card, post, "post");
      }
      elements.content.querySelectorAll("[data-delete-content]").forEach((button) => button.addEventListener("click", async () => {
        const type = button.dataset.deleteContent;
        const label = type === "story" ? "story" : "post";
        if (!confirm(`Delete this ${label}? This cannot be undone.`)) return;
        button.disabled = true;
        try {
          await postChat("delete_content", { type, targetId: button.dataset.contentId });
          await refresh();
          toast(`${label[0].toUpperCase()}${label.slice(1)} deleted.`);
        } catch (error) {
          button.disabled = false;
          toast(error.message);
        }
      }));
    };
    const storyForm = $("#story-form");
    const postForm = $("#post-form");
    const closeComposer = (form) => {
      form.hidden = true;
      $("#composer-shelf").append(form);
      $("#overlay-root").innerHTML = "";
    };
    const openComposer = (kind) => {
      const form = kind === "story" ? storyForm : postForm;
      const title = kind === "story" ? "Add to your story" : "Make a post";
      const overlay = $("#overlay-root");
      overlay.innerHTML = `
        <div class="modal-backdrop composer-backdrop">
          <section class="composer-modal" role="dialog" aria-modal="true" aria-label="${title}">
            <header class="composer-modal-header">
              <strong>${title}</strong>
              <button type="button" class="modal-close" aria-label="Close">×</button>
            </header>
          </section>
        </div>`;
      form.hidden = false;
      $(".composer-modal", overlay).append(form);
      const backdrop = $(".composer-backdrop", overlay);
      $(".modal-close", overlay).addEventListener("click", () => closeComposer(form));
      backdrop.addEventListener("click", (event) => {
        if (event.target === backdrop) closeComposer(form);
      });
      $("textarea", form).focus();
    };
    $("#story-strip").addEventListener("click", (event) => {
      const button = event.target.closest("[data-open-composer]");
      if (button) openComposer(button.dataset.openComposer);
    });
    $("#story-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const formData = new FormData(form);
      const text = formData.get("text").toString().trim();
      try {
        await postChat("create_story", { text, media: storyPicker.getMedia(), visibility: formData.get("visibility") });
        form.reset();
        storyPicker.clear();
        closeComposer(form);
        await refresh();
        toast("Story posted.");
      } catch (error) { toast(error.message); }
    });
    $("#post-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const formData = new FormData(form);
      const text = formData.get("text").toString().trim();
      try {
        await postChat("create_post", { text, media: postPicker.getMedia(), visibility: formData.get("visibility") });
        form.reset();
        postPicker.clear();
        closeComposer(form);
        await refresh();
        toast("Post shared.");
      } catch (error) { toast(error.message); }
    });
    await refresh();
  };
  const mediaPickerMarkup = (prefix, maxFiles) => `
    <div class="image-picker">
      <label class="image-drop" id="${prefix}-drop" for="${prefix}-input">
        <span class="image-drop-icon">＋</span><strong>Drop photos or videos here, or browse</strong>
        <small>JPG, PNG, WebP, GIF, MP4 or WebM · 4 MB total · up to ${maxFiles} files</small>
      </label>
      <input class="image-file-input" id="${prefix}-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" multiple>
      <div class="image-preview-list" id="${prefix}-preview"></div>
    </div>`;
  const setupMediaPicker = ({ inputId, dropId, previewId, maxFiles }) => {
    let media = [];
    const input = $(`#${inputId}`);
    const drop = $(`#${dropId}`);
    const preview = $(`#${previewId}`);
    const draw = () => {
      preview.innerHTML = media.map((item, index) => `
        <div class="image-preview">${item.type === "video" ? `<video src="${escapeHtml(item.data)}" muted></video>` : `<img src="${escapeHtml(item.data)}" alt="${escapeHtml(item.name)}">`}<button type="button" data-remove-media="${index}" aria-label="Remove file">×</button></div>`).join("");
      preview.querySelectorAll("[data-remove-media]").forEach((button) => button.addEventListener("click", () => {
        media.splice(Number(button.dataset.removeMedia), 1);
        draw();
      }));
    };
    const addFiles = async (fileList) => {
      const files = [...fileList];
      if (files.length + media.length > maxFiles) return toast(`Choose no more than ${maxFiles} files.`);
      const accepted = ["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm"];
      if (files.some((file) => !accepted.includes(file.type))) return toast("Choose JPG, PNG, WebP, GIF, MP4, or WebM files.");
      if (files.some((file) => file.size > (file.type.startsWith("image/") ? 1024 * 1024 : 4 * 1024 * 1024))) {
        return toast("Images must be at most 1 MB and videos at most 4 MB.");
      }
      if (files.reduce((total, file) => total + file.size, media.reduce((total, item) => total + item.size, 0)) > 4 * 1024 * 1024) {
        return toast("The combined upload size cannot exceed 4 MB.");
      }
      try {
        const uploaded = await Promise.all(files.map((file) => new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve({ name: file.name, type: file.type.startsWith("video/") ? "video" : "image", data: String(reader.result), size: file.size });
          reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
          reader.readAsDataURL(file);
        })));
        media.push(...uploaded);
        draw();
      } catch (error) { toast(error.message); }
    };
    input.addEventListener("change", () => { addFiles(input.files); input.value = ""; });
    drop.addEventListener("dragover", (event) => { event.preventDefault(); drop.classList.add("drag-over"); });
    drop.addEventListener("dragleave", () => drop.classList.remove("drag-over"));
    drop.addEventListener("drop", (event) => { event.preventDefault(); drop.classList.remove("drag-over"); addFiles(event.dataTransfer.files); });
    draw();
    return { getMedia: () => media.map(({ type, data }) => ({ type, data })), clear: () => { media = []; draw(); } };
  };
  const reactionOptions = ["👍", "❤️", "😂", "😮", "😢", "👏"];
  const interactionPanelMarkup = (item, type) => {
    const counts = item.reactionCounts || {};
    const comments = item.comments || [];
    return `<section class="interaction-panel" data-interaction-panel data-type="${type}" data-id="${escapeHtml(item.id)}">
      <div class="reaction-buttons">${reactionOptions.map((emoji) => `
        <button type="button" class="reaction-button${item.myReaction === emoji ? " selected" : ""}" data-react="${emoji}" aria-pressed="${item.myReaction === emoji}" aria-label="React with ${emoji}">
          <span>${emoji}</span>${counts[emoji] ? `<small>${counts[emoji]}</small>` : ""}
        </button>`).join("")}</div>
      <div class="comment-list">${comments.map((comment) => `
        <p><strong>${escapeHtml(comment.displayName || `@${comment.username || "user"}`)}</strong> ${linkifyText(comment.text)}</p>`).join("")}</div>
      <form class="comment-form">
        <input name="text" type="text" maxlength="500" placeholder="Write a comment..." aria-label="Write a comment" required>
        <button type="submit" aria-label="Post comment">Send</button>
      </form>
    </section>`;
  };
  const bindInteractionPanel = (root, item, type) => {
    const panel = $("[data-interaction-panel]", root);
    if (!panel) return;
    const updatePanel = (interactions) => {
      Object.assign(item, interactions);
      panel.outerHTML = interactionPanelMarkup(item, type);
      bindInteractionPanel(root, item, type);
    };
    panel.querySelectorAll("[data-react]").forEach((button) => button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const data = await postChat("react_content", { type, targetId: item.id, emoji: button.dataset.react });
        updatePanel(data.interactions);
      } catch (error) {
        button.disabled = false;
        toast(error.message);
      }
    }));
    $(".comment-form", panel).addEventListener("submit", async (event) => {
      event.preventDefault();
      const input = $('input[name="text"]', event.currentTarget);
      const text = input.value.trim();
      if (!text) return;
      const submit = $("button[type='submit']", event.currentTarget);
      submit.disabled = true;
      try {
        const data = await postChat("comment_content", { type, targetId: item.id, text });
        updatePanel(data.interactions);
      } catch (error) {
        submit.disabled = false;
        toast(error.message);
      }
    });
  };
  $("#app-view").addEventListener("click", (event) => {
    const avatar = event.target.closest("[data-profile-id]");
    if (!avatar) return;
    event.preventDefault();
    event.stopPropagation();
    openProfile(avatar.dataset.profileId);
  });
  $("#app-view").addEventListener("keydown", (event) => {
    const profile = event.target.closest(".story-chip[data-profile-id]");
    if (profile && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      openProfile(profile.dataset.profileId);
    }
  });
  const openProfile = async (userId) => {
    try {
      const data = await chatApi("profile", { userId });
      const person = data.user;
      const overlay = $("#overlay-root");
      overlay.innerHTML = `
        <div class="modal-backdrop" data-close-overlay>
          <section class="profile-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(person.displayName)}'s profile">
            <button type="button" class="modal-close" data-close-overlay aria-label="Close">×</button>
            ${avatarMarkup(person, "profile-avatar-large")}
            <h2>${escapeHtml(person.displayName)}</h2><p class="profile-handle">${escapeHtml(handle(person.username))}</p>
            ${person.id !== state.user.id && !state.admin ? `<button type="button" class="button button-yellow profile-message-button" id="profile-message">Message</button>` : ""}
            ${person.status ? `<p class="profile-status">${linkifyText(person.status)}</p>` : ""}
            ${person.statusImage ? `<img class="profile-status-image" src="${escapeHtml(person.statusImage)}" alt="Status photo">` : ""}
            ${person.id === state.user.id ? `<label class="profile-photo-upload">Change profile picture<input type="file" id="profile-picture-input" accept="image/jpeg,image/png,image/webp,image/gif"></label><button class="text-button" id="remove-profile-picture" type="button">Remove profile picture</button>` : ""}
            <section class="profile-updates"><h3>Stories</h3>            ${data.stories.length ? data.stories.map((story) => `<div class="profile-story-entry" data-open-story="${escapeHtml(story.id)}" role="button" tabindex="0">${story.text ? linkifyText(story.text) : "View story"} <small>${escapeHtml(new Date(story.createdAt).toLocaleString())}</small>${mediaMarkup(story.media || [], "profile-story-media")}</div>`).join("") : `<p class="muted">No active stories.</p>`}</section>
            ${data.posts.length ? `<section class="profile-updates"><h3>Posts</h3>${data.posts.map((post) => `<article class="profile-post">${post.text ? `<p>${linkifyText(post.text)}</p>` : ""}${mediaMarkup(post.media || [], "profile-story-media")}${interactionPanelMarkup(post, "post")}</article>`).join("")}</section>` : ""}
          </section>
        </div>`;
      overlay.querySelectorAll("[data-close-overlay]").forEach((element) => element.addEventListener("click", (event) => {
        if (event.target === element || element.classList.contains("modal-close")) overlay.innerHTML = "";
      }));
      $("#profile-message")?.addEventListener("click", async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          await postChat("add_contact", { username: person.username });
          overlay.innerHTML = "";
          await openItem({
            kind: "dm",
            id: person.id,
            name: person.displayName,
            username: person.username,
            caption: handle(person.username),
            profileImage: person.profileImage,
            hasStatus: person.hasStatus,
            hasActiveStory: person.hasActiveStory,
            available: true,
          });
        } catch (error) {
          button.disabled = false;
          toast(error.message);
        }
      });
      overlay.querySelectorAll("[data-open-story]").forEach((button) => button.addEventListener("click", (event) => {
        if (event.target.closest("video, a")) return;
        const story = data.stories.find((item) => item.id === button.dataset.openStory);
        if (story) openStory(story, person);
      }));
      data.posts.forEach((post) => {
        const card = overlay.querySelector(`.profile-post [data-interaction-panel][data-id="${CSS.escape(post.id)}"]`)?.closest(".profile-post");
        if (card) bindInteractionPanel(card, post, "post");
      });
      $("#profile-picture-input")?.addEventListener("change", async (event) => {
        const [file] = event.target.files;
        if (!file) return;
        if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) || file.size > 1024 * 1024) {
          toast("Choose a JPG, PNG, WebP, or GIF image under 1 MB.");
          event.target.value = "";
          return;
        }
        try {
          const image = await readImage(file);
          const updated = await postChat("set_profile_image", { image: image.data });
          state.user.profileImage = updated.profileImage;
          await showApp();
          await openProfile(userId);
          toast("Profile picture updated.");
        } catch (error) { toast(error.message); }
      });
      $("#remove-profile-picture")?.addEventListener("click", async () => {
        try {
          await postChat("set_profile_image", { image: "" });
          state.user.profileImage = null;
          await showApp();
          await openProfile(userId);
        } catch (error) { toast(error.message); }
      });
    } catch (error) { toast(error.message); }
  };
  const openStory = (story, author) => {
    const media = story.media || [];
    $("#overlay-root").innerHTML = `
      <div class="modal-backdrop story-backdrop" data-close-overlay>
        <section class="story-viewer" role="dialog" aria-modal="true" aria-label="Story by ${escapeHtml(author.displayName)}">
          <button type="button" class="modal-close" data-close-overlay aria-label="Close">×</button>
          <header>${avatarMarkup(author)}<div><strong>${escapeHtml(author.displayName)}</strong><small>${escapeHtml(new Date(story.createdAt).toLocaleString())}</small></div></header>
          ${story.text ? `<p>${linkifyText(story.text)}</p>` : ""}
          <div class="story-viewer-media">${mediaMarkup(media, "story-viewer-item")}</div>
          ${interactionPanelMarkup(story, "story")}
        </section>
      </div>`;
    bindInteractionPanel($("#overlay-root"), story, "story");
    $("#overlay-root").querySelectorAll("[data-close-overlay]").forEach((element) => element.addEventListener("click", (event) => {
      if (event.target === element || element.classList.contains("modal-close")) $("#overlay-root").innerHTML = "";
    }));
    $("#overlay-root").querySelectorAll("[data-profile-id]").forEach((button) => button.addEventListener("click", () => openProfile(button.dataset.profileId)));
  };
  const renderStatus = () => {
    setTitle("Update status", "A LITTLE LIFE UPDATE");
    elements.content.classList.remove("hidden");
    elements.content.innerHTML = `
      <div class="content-heading"><div><h3>Your status</h3><p>Share a short message, a photo, or both. Statuses expire after 24 hours.</p></div></div>
      <form class="status-form" id="status-form">
        <textarea name="status" maxlength="80" placeholder="What's your status?" aria-label="Status text">${escapeHtml(state.user.status || "")}</textarea>
        ${imagePickerMarkup("status-image", false)}
        ${audienceSelectMarkup("visibility", state.user.statusVisibility || "public")}
        <div class="status-form-actions"><button class="button button-yellow" type="submit">Save status</button><button class="text-button" type="button" id="clear-status">Clear status</button></div>
      </form>`;
    const picker = setupImagePicker({
      inputId: "status-image-input",
      dropId: "status-image-drop",
      previewId: "status-image-preview",
      maxFiles: 1,
      initialImages: state.user.statusImage ? [state.user.statusImage] : [],
    });
    $("#status-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const formData = new FormData(event.currentTarget);
      const status = formData.get("status").toString().trim();
      try {
        const data = await postChat("set_status", { status, image: picker.getImages()[0] || "", visibility: formData.get("visibility") });
        state.user.status = data.status;
        state.user.statusImage = data.statusImage;
        state.user.statusVisibility = data.visibility;
        state.user.statusExpiresAt = data.statusExpiresAt;
        state.user.hasStatus = Boolean(data.status || data.statusImage);
        updateMyAvatar();
        $("#my-status").textContent = data.status || (data.statusImage ? "Photo status" : "Set a status");
        toast("Status updated.");
        showView("welcome");
      } catch (error) { toast(error.message); }
    });
    $("#clear-status").addEventListener("click", async () => {
      try {
        const visibility = $('select[name="visibility"]', $("#status-form")).value;
        const data = await postChat("set_status", { status: "", image: "", visibility });
        state.user.status = "";
        state.user.statusImage = null;
        state.user.statusVisibility = data.visibility;
        state.user.statusExpiresAt = null;
        state.user.hasStatus = false;
        updateMyAvatar();
        $("#my-status").textContent = "Set a status";
        toast("Status cleared.");
        showView("welcome");
      } catch (error) { toast(error.message); }
    });
  };
  const imagePickerMarkup = (prefix, multiple) => `
    <div class="image-picker">
      <label class="image-drop" id="${prefix}-drop" for="${prefix}-input">
        <span class="image-drop-icon">＋</span><strong>Drop ${multiple ? "up to 5 images" : "an image"} here or browse</strong>
        <small>JPG, PNG, WebP or GIF · 1 MB per image</small>
      </label>
      <input class="image-file-input" id="${prefix}-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif" ${multiple ? "multiple" : ""}>
      <div class="image-preview-list" id="${prefix}-preview"></div>
    </div>`;
  const readImage = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, data: String(reader.result) });
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
  const setupImagePicker = ({ inputId, dropId, previewId, maxFiles, initialImages = [] }) => {
    let images = initialImages.map((data, index) => ({ name: `Current image ${index + 1}`, data }));
    const input = $(`#${inputId}`);
    const drop = $(`#${dropId}`);
    const preview = $(`#${previewId}`);
    const draw = () => {
      preview.innerHTML = images.map((image, index) => `
        <div class="image-preview"><img src="${escapeHtml(image.data)}" alt="${escapeHtml(image.name)}"><button type="button" data-remove-image="${index}" aria-label="Remove image">×</button></div>`).join("");
      preview.querySelectorAll("[data-remove-image]").forEach((button) => button.addEventListener("click", () => {
        images.splice(Number(button.dataset.removeImage), 1);
        draw();
      }));
    };
    const addFiles = async (fileList) => {
      const files = [...fileList];
      if (files.length + images.length > maxFiles) {
        toast(`Choose no more than ${maxFiles} ${maxFiles === 1 ? "image" : "images"}.`);
        return;
      }
      if (files.some((file) => !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type))) {
        toast("Choose JPG, PNG, WebP or GIF images.");
        return;
      }
      if (files.some((file) => file.size > 1024 * 1024)) {
        toast("Each image must be 1 MB or smaller.");
        return;
      }
      const currentSize = images.reduce((total, image) => total + Math.max(0, Math.floor((image.data.length - image.data.indexOf(",") - 1) * 0.75)), 0);
      if (currentSize + files.reduce((total, file) => total + file.size, 0) > 4 * 1024 * 1024) {
        toast("The combined image size cannot exceed 4 MB.");
        return;
      }
      try {
        images.push(...await Promise.all(files.map(readImage)));
        draw();
      } catch (error) { toast(error.message); }
    };
    input.addEventListener("change", () => {
      addFiles(input.files);
      input.value = "";
    });
    drop.addEventListener("dragover", (event) => {
      event.preventDefault();
      drop.classList.add("drag-over");
    });
    drop.addEventListener("dragleave", () => drop.classList.remove("drag-over"));
    drop.addEventListener("drop", (event) => {
      event.preventDefault();
      drop.classList.remove("drag-over");
      addFiles(event.dataTransfer.files);
    });
    draw();
    return { getImages: () => images.map((image) => image.data), clear: () => { images = []; draw(); } };
  };
  const renderAbout = async () => {
    setTitle("About", "ABOUT PING");
    elements.content.classList.remove("hidden");
    elements.content.innerHTML = `<p class="muted">Loading About...</p>`;
    try {
      const response = await fetch("about.txt", { headers: { Accept: "text/plain" } });
      if (!response.ok) throw new Error(`Could not load about.txt (HTTP ${response.status}).`);
      const aboutText = await response.text();
      elements.content.innerHTML = `
        <div class="content-heading"><div><h3>About Ping</h3><p>What this app is about.</p></div></div>
        <article class="about-card">${linkifyText(aboutText.trim())}</article>`;
    } catch (error) {
      elements.content.innerHTML = `<p class="form-error">${escapeHtml(error.message || "Could not load about.txt.")}</p>`;
    }
  };
  const renderSettings = () => {
    setTitle("Settings", "MAKE IT YOURS");
    elements.content.classList.remove("hidden");
    const dark = document.body.classList.contains("dark");
    elements.content.innerHTML = `
      <div class="content-heading"><div><h3>Settings</h3><p>A couple of ways to make Ping feel like yours.</p></div></div>
      <div class="settings-list">
        <div class="settings-row"><div><strong>Dark mode</strong><small>Use a darker look for your chats.</small></div><button class="toggle ${dark ? "on" : ""}" id="dark-toggle" aria-label="Toggle dark mode" aria-pressed="${dark}"></button></div>
        <div class="settings-row"><div><strong>Your username</strong><small>${escapeHtml(handle(state.user.username))}</small></div></div>
        <div class="settings-row"><div><strong>Blocked people</strong><small>Manage people you've blocked.</small></div><button class="button button-yellow" id="manage-blocked">Manage</button></div>
      </div>`;
    $("#dark-toggle").addEventListener("click", () => {
      const enabled = !document.body.classList.contains("dark");
      document.body.classList.toggle("dark", enabled);
      localStorage.setItem("ping-dark-mode", String(enabled));
      $("#dark-toggle").classList.toggle("on", enabled);
      $("#dark-toggle").setAttribute("aria-pressed", String(enabled));
    });
    $("#manage-blocked").addEventListener("click", showBlocked);
  };
  const showBlocked = async () => {
    const blockedData = await chatApi("blocked_users");
    const users = blockedData.users || [];
    elements.content.innerHTML = `
      <div class="content-heading"><div><h3>Blocked people</h3><p>Unblock someone to let them contact you again.</p></div><button class="text-button" id="back-settings">← Settings</button></div>
      <div class="people-list">${users.length ? users.map((person) => `<article class="person-row"><span class="avatar">${escapeHtml(initials(person.displayName))}</span><div class="person-copy"><strong>${escapeHtml(person.displayName)}</strong><small>${escapeHtml(handle(person.username))}</small></div><button class="button button-yellow" data-unblock="${person.id}">Unblock</button></article>`).join("") : `<p class="muted">You haven't blocked anyone.</p>`}</div>`;
    $("#back-settings").addEventListener("click", renderSettings);
    elements.content.querySelectorAll("[data-unblock]").forEach((button) => button.addEventListener("click", async () => {
      try {
        await postChat("unblock_user", { userId: button.dataset.unblock });
        toast("Person unblocked.");
        await showBlocked();
      } catch (error) { toast(error.message); }
    }));
  };
  const renderAdmin = async () => {
    if (!state.admin) return;
    setTitle("Admin dashboard", "SITE OVERVIEW");
    elements.content.classList.remove("hidden");
    elements.content.innerHTML = `<p class="muted">Loading dashboard...</p>`;
    try {
      const data = await chatApi("admin_data");
      elements.content.innerHTML = `
        <div class="content-heading"><div><h3>Admin dashboard</h3><p>Manage accounts and review app activity.</p></div></div>
        <div class="admin-stats">
          <div class="stat-card"><strong>${data.stats.users}</strong><small>Registered users</small></div>
          <div class="stat-card"><strong>${data.stats.groups}</strong><small>Groups</small></div>
          <div class="stat-card"><strong>${data.stats.conversations}</strong><small>Direct chats</small></div>
        </div>
        <div class="content-heading"><div><h3>Accounts</h3></div></div>
        <div class="admin-users">${data.users.map((person) => `
          <article class="admin-card"><span class="avatar">${escapeHtml(initials(person.displayName))}</span>
            <div class="person-copy"><strong>${escapeHtml(person.displayName)} <small>${escapeHtml(handle(person.username))}</small></strong><small>Joined ${escapeHtml(person.createdAt ? new Date(person.createdAt).toLocaleDateString() : "unknown")}</small></div>
            ${person.disabled ? `<span class="blocked-label">Disabled</span>` : ""}
            <button class="button ${person.disabled ? "button-yellow" : "button-dark"}" data-toggle-user="${person.id}">${person.disabled ? "Enable" : "Disable"}</button>
          </article>`).join("") || `<p class="muted">No users have signed up yet.</p>`}</div>`;
      elements.content.querySelectorAll("[data-toggle-user]").forEach((button) => button.addEventListener("click", async () => {
        try {
          await postChat("admin_toggle_user", { userId: button.dataset.toggleUser });
          await renderAdmin();
          toast("Account updated.");
        } catch (error) { toast(error.message); }
      }));
    } catch (error) { elements.content.innerHTML = `<p class="form-error">${escapeHtml(error.message)}</p>`; }
  };
  const startNewChat = async () => {
    if (state.admin) return toast("Admin accounts don't have conversations.");
    try {
      await renderDiscover();
    } catch (error) { toast(error.message); }
  };
  const createGroup = async () => {
    await loadContacts();
    if (state.contacts.length < 1) return toast("Add at least one contact before creating a group.");
    const name = prompt("Name your group:");
    if (!name) return;
    const names = state.contacts.map((person, index) => `${index + 1}. ${person.displayName} (${handle(person.username)})`).join("\n");
    const selection = prompt(`Enter the numbers for people to add, separated by commas:\n${names}`);
    if (!selection) return;
    const members = selection.split(",").map((part) => Number.parseInt(part.trim(), 10)).filter((number) => Number.isInteger(number) && number > 0 && number <= state.contacts.length).map((number) => state.contacts[number - 1].username);
    if (!members.length) return toast("Choose at least one valid contact.");
    try {
      const data = await postChat("create_group", { name: name.trim(), members });
      await renderConversationList();
      openItem({ kind: "group", ...data.group });
    } catch (error) { toast(error.message); }
  };

  elements.authSwitch.addEventListener("click", () => {
    state.authMode = state.authMode === "login" ? "signup" : "login";
    renderAuthMode();
  });
  elements.authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    elements.authError.textContent = "";
    const form = new FormData(elements.authForm);
    const username = form.get("username").toString().trim().replace(/^@/, "");
    const password = form.get("password").toString();
    try {
      const data = state.authMode === "signup"
        ? await authPost("signup", { displayName: form.get("displayName").toString(), username, suffix: form.get("suffix").toString(), password })
        : await authPost("login", { username, password });
      state.user = data.user;
      state.admin = Boolean(data.admin);
      await showApp();
    } catch (error) { elements.authError.textContent = error.message; }
  });
  elements.messageForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = elements.messageInput.value.trim();
    const media = state.messagePicker?.getMedia() || [];
    if ((!text && !media.length) || !state.current) return;
    const current = state.current;
    const submitButton = $("button[type='submit']", elements.messageForm);
    submitButton.disabled = true;
    elements.messageInput.value = "";
    try {
      if (current.kind === "dm") await postChat("send_dm", { userId: current.id, text, media });
      else if (current.kind === "group") await postChat("send_group", { groupId: current.id, text, media });
      else await postChat("send_global", { text, media });
      state.messagePicker.clear();
      await refreshMessages();
    } catch (error) {
      elements.messageInput.value = text;
      toast(error.message);
    } finally {
      submitButton.disabled = false;
    }
  });
  $("#status-button").addEventListener("click", async () => {
    showView("status");
  });
  $("#settings-button").addEventListener("click", () => showView("settings"));
  $("#new-chat").addEventListener("click", startNewChat);
  $("#top-new-chat").addEventListener("click", startNewChat);
  $("#welcome-find").addEventListener("click", () => showView("discover"));
  $("#logout-button").addEventListener("click", async () => {
    try {
      await authPost("logout");
      state.user = null;
      state.admin = false;
      state.unreadCounts = {};
      showAuth();
      updateDocumentTitle();
    } catch (error) { toast(error.message); }
  });
  $$(".nav-link[data-view]").forEach((button) => button.addEventListener("click", () => {
    if (button.dataset.view === "global" && state.admin) return toast("Admin accounts can't join chats.");
    showView(button.dataset.view);
  }));
  $("#open-sidebar").addEventListener("click", () => {
    $(".sidebar").classList.add("open");
    $("#sidebar-scrim").classList.remove("hidden");
    state.mobileOpen = true;
  });
  $("#close-sidebar").addEventListener("click", closeMobileMenu);
  $("#sidebar-scrim").addEventListener("click", closeMobileMenu);

  function $$(selector, root = document) { return [...root.querySelectorAll(selector)]; }
  async function init() {
    renderAuthMode();
    try {
      const data = await api("Signup.php?action=session");
      state.csrf = data.csrf || "";
      state.user = data.user;
      state.admin = Boolean(data.admin);
      if (state.user) await showApp();
      else showAuth();
    } catch (error) {
      elements.authError.textContent = error.message;
      showAuth();
    }
  }
  init();
})();
