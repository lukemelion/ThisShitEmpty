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
  const state = { user: null, csrf: "", admin: false, authMode: "login", view: "welcome", current: null, contacts: [], groups: [], unreadCounts: {}, pollTimer: null, unreadTimer: null, pageTitle: "Messages", mobileOpen: false };

  const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
  const handle = (username) => `@${username}`;
  const initials = (name) => String(name || "?").trim().slice(0, 1).toUpperCase();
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
    state.unreadCounts = data.counts || {};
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
    $("#my-avatar").textContent = initials(state.user.displayName);
    $("#my-status").textContent = state.user.status || (state.user.statusImage ? "Photo status" : "Set a status");
    $("#admin-link").classList.toggle("hidden", !state.admin);
    document.body.classList.toggle("dark", localStorage.getItem("ping-dark-mode") === "true");
    if (!state.admin) {
      await Promise.all([loadContacts(), loadGroups()]);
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
  };
  const loadContacts = async () => {
    const data = await chatApi("contacts");
    state.contacts = data.contacts || [];
  };
  const loadGroups = async () => {
    const data = await chatApi("groups");
    state.groups = data.groups || [];
  };
  const renderConversationList = async () => {
    if (state.admin) {
      elements.conversationList.innerHTML = `<p class="muted" style="padding:8px;font-size:11px">Admin account</p>`;
      return;
    }
    await Promise.all([loadContacts(), loadGroups()]);
    const items = [
      ...state.contacts.map((person) => ({ kind: "dm", id: person.id, name: person.displayName, username: person.username, caption: handle(person.username) })),
      ...state.groups.map((group) => ({ kind: "group", id: group.id, name: group.name, caption: `${group.memberCount} people` })),
    ];
    elements.conversationList.innerHTML = items.length ? items.map((item) => `
      <button class="conversation-item" data-kind="${item.kind}" data-id="${item.id}">
        <span class="avatar">${escapeHtml(initials(item.name))}</span>
        <span class="item-copy"><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.caption)}</small></span>
        ${item.kind === "dm" && state.unreadCounts[item.id] ? `<span class="unread-badge">${state.unreadCounts[item.id]}</span>` : ""}
        ${item.kind === "group" ? `<span class="item-kind">GROUP</span>` : ""}
      </button>`).join("") : `<p class="muted" style="padding:8px;font-size:11px">Your conversations will show up here.</p>`;
    elements.conversationList.querySelectorAll(".conversation-item").forEach((button) => {
      button.addEventListener("click", () => {
        const item = items.find((entry) => entry.id === button.dataset.id);
        openItem(item);
      });
    });
  };
  const openItem = async (item) => {
    if (!item) return;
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
    elements.chatHeader.innerHTML = `
      <span class="avatar">${escapeHtml(initials(state.current.name))}</span>
      <div class="header-copy"><strong>${escapeHtml(state.current.name)}</strong><small>${escapeHtml(state.current.caption || (state.current.kind === "global" ? "Messages are visible to everyone." : ""))}</small></div>
      ${state.current.kind === "dm" ? `<div class="header-actions"><button class="icon-button" id="block-button" title="Block this person" aria-label="Block this person">⊘</button></div>` : ""}`;
    elements.messageForm.classList.remove("hidden");
    elements.messageInput.disabled = false;
    elements.chatNote.textContent = state.current.kind === "global" ? "Be kind. Keep personal information private." : "";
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
      return `<article class="message-row${mine ? " mine" : ""}">${author}<div class="message-bubble">${escapeHtml(message.text)}</div><div class="message-meta"><time class="message-time">${escapeHtml(formatTime(message.createdAt))}</time>${receipt}</div></article>`;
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
            <span class="avatar">${escapeHtml(initials(person.displayName))}</span>
            <div class="person-copy"><strong>${escapeHtml(person.displayName)}</strong><small>${escapeHtml(handle(person.username))}${person.status ? ` · ${escapeHtml(person.status)}` : person.statusImage ? " · Photo status" : ""}</small></div>
            ${person.statusImage ? `<img class="status-thumbnail" src="${escapeHtml(person.statusImage)}" alt="Status photo from ${escapeHtml(person.displayName)}">` : ""}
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
  const renderStories = async () => {
    setTitle("Stories", "LITTLE LIFE UPDATES");
    elements.content.classList.remove("hidden");
    elements.content.innerHTML = `
      <div class="content-heading"><div><h3>Stories</h3><p>Share a quick update. Stories disappear after 24 hours.</p></div></div>
      <form class="story-form" id="story-form">
        <textarea name="text" maxlength="280" placeholder="What's happening?"></textarea>
        ${imagePickerMarkup("story-image", true)}
        <button class="button button-yellow">Post story</button>
      </form>
      <div class="story-grid" id="story-grid"></div>`;
    const storyPicker = setupImagePicker({ inputId: "story-image-input", dropId: "story-image-drop", previewId: "story-image-preview", maxFiles: 5 });
    const refresh = async () => {
      const data = await chatApi("stories");
      $("#story-grid").innerHTML = data.stories.length ? data.stories.map((story) => `
        <article class="story-card"><div><strong>${escapeHtml(story.displayName)} <small>${escapeHtml(handle(story.username))}</small></strong>${story.text ? `<p>${escapeHtml(story.text)}</p>` : ""}${(story.images || []).map((image) => `<img class="story-image" src="${escapeHtml(image)}" alt="Story image">`).join("")}</div><small>${escapeHtml(new Date(story.createdAt).toLocaleString())}</small></article>`).join("") : `<p class="muted">No stories yet. Post the first one!</p>`;
    };
    $("#story-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const text = new FormData(event.currentTarget).get("text").toString().trim();
      try {
        await postChat("create_story", { text, images: storyPicker.getImages() });
        event.currentTarget.reset();
        storyPicker.clear();
        await refresh();
        toast("Story posted.");
      } catch (error) { toast(error.message); }
    });
    await refresh();
  };
  const renderStatus = () => {
    setTitle("Update status", "A LITTLE LIFE UPDATE");
    elements.content.classList.remove("hidden");
    elements.content.innerHTML = `
      <div class="content-heading"><div><h3>Your status</h3><p>Share a short message, a photo, or both.</p></div></div>
      <form class="status-form" id="status-form">
        <textarea name="status" maxlength="80" placeholder="What's your status?" aria-label="Status text">${escapeHtml(state.user.status || "")}</textarea>
        ${imagePickerMarkup("status-image", false)}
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
      const status = new FormData(event.currentTarget).get("status").toString().trim();
      try {
        const data = await postChat("set_status", { status, image: picker.getImages()[0] || "" });
        state.user.status = data.status;
        state.user.statusImage = data.statusImage;
        $("#my-status").textContent = data.status || (data.statusImage ? "Photo status" : "Set a status");
        toast("Status updated.");
        showView("welcome");
      } catch (error) { toast(error.message); }
    });
    $("#clear-status").addEventListener("click", async () => {
      try {
        await postChat("set_status", { status: "", image: "" });
        state.user.status = "";
        state.user.statusImage = null;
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
    if (!text || !state.current) return;
    const current = state.current;
    elements.messageInput.value = "";
    try {
      if (current.kind === "dm") await postChat("send_dm", { userId: current.id, text });
      else if (current.kind === "group") await postChat("send_group", { groupId: current.id, text });
      else await postChat("send_global", { text });
      await refreshMessages();
    } catch (error) { elements.messageInput.value = text; toast(error.message); }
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
