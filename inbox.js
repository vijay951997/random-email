// Temporary inbox backed by Maildrop (https://docs.maildrop.cc).
// Maildrop has no accounts: a mailbox exists as soon as mail is sent to it, and
// anyone who knows its name can read it. The name must therefore be unguessable.
{
    const API_URL = "https://api.maildrop.cc/graphql";
    const STORAGE_KEY = "mailbox";
    const POLL_INTERVAL_MS = 15000;
    const MIN_REFRESH_GAP_MS = 10000; // Maildrop asks for no more than one listing per 10 seconds.

    const LIST_QUERY = `query GetInbox($mailbox: String!) {
        inbox(mailbox: $mailbox) { id subject date headerfrom }
    }`;
    const MESSAGE_QUERY = `query GetMessage($mailbox: String!, $id: String!) {
        message(mailbox: $mailbox, id: $id) { id subject headerfrom html data }
    }`;

    // Emails are untrusted. The iframe sandbox stops scripts and forms; this policy
    // also stops remote images, which senders use to track when mail is opened.
    const MESSAGE_HEAD = `<!DOCTYPE html>
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
        <meta name="referrer" content="no-referrer">
        <base target="_blank">`;

    const element = (id) => document.getElementById(id);
    const status = element("inboxStatus");
    const messageList = element("messages");
    const messageView = element("messageView");

    let mailbox = "";
    let openMessageId = null;
    let refreshTimer = null;
    let lastRefreshAt = -Infinity;
    let latestRefresh = 0;

    function newMailboxName() {
        const bytes = crypto.getRandomValues(new Uint8Array(8));
        return "t" + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    }

    async function queryMaildrop(query, variables) {
        const response = await fetch(API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ query, variables }),
            signal: AbortSignal.timeout(15000),
        });
        if (response.status === 429) {
            throw new Error("Too many requests. Wait a few seconds and try again.");
        }
        if (!response.ok) {
            throw new Error("The mail service returned an error (" + response.status + ").");
        }
        const { data, errors } = await response.json();
        if (errors || !data) {
            throw new Error("The mail service couldn't answer the request.");
        }
        return data;
    }

    function showError(error) {
        // fetch reports network failures as TypeError with a browser-specific message.
        status.textContent = error instanceof TypeError || error.name === "TimeoutError"
            ? "Couldn't reach the mail service. Check your connection."
            : error.message;
    }

    function renderMessages(messages) {
        messageList.replaceChildren(...messages.map((message) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "message";
            button.dataset.id = message.id;

            const subject = document.createElement("strong");
            subject.textContent = message.subject || "(no subject)";
            const details = document.createElement("span");
            details.textContent = message.headerfrom + " · " + new Date(message.date).toLocaleString();
            button.append(subject, details);
            button.addEventListener("click", () => openMessage(message.id));

            const item = document.createElement("li");
            item.append(button);
            return item;
        }));
    }

    // Every refresh goes through this one timer, so clicks and polling share the cooldown.
    function scheduleRefresh(delay) {
        clearTimeout(refreshTimer);
        const cooldown = lastRefreshAt + MIN_REFRESH_GAP_MS - performance.now();
        refreshTimer = setTimeout(refreshInbox, Math.max(delay, cooldown, 0));
    }

    function requestRefresh() {
        status.textContent = "Checking for email…";
        scheduleRefresh(0);
    }

    async function refreshInbox() {
        refreshTimer = null;
        if (document.hidden) return; // Resumes on visibilitychange.

        lastRefreshAt = performance.now();
        const refresh = ++latestRefresh;
        try {
            const { inbox } = await queryMaildrop(LIST_QUERY, { mailbox });
            if (refresh !== latestRefresh) return; // Superseded by a newer refresh or address.

            // Re-render only on change, so polling doesn't steal keyboard focus.
            const shownIds = [...messageList.querySelectorAll("button")].map((button) => button.dataset.id);
            if (inbox.map((message) => message.id).join() !== shownIds.join()) {
                renderMessages(inbox);
            }
            status.textContent = inbox.length
                ? inbox.length + (inbox.length === 1 ? " message" : " messages")
                : "Waiting for email. New messages appear automatically.";
        } catch (error) {
            if (refresh === latestRefresh) showError(error);
        } finally {
            // Keep polling, unless a refresh is already waiting to run.
            if (refresh === latestRefresh && refreshTimer === null) {
                scheduleRefresh(POLL_INTERVAL_MS);
            }
        }
    }

    function messageDocument({ html, data }) {
        const body = html || "";
        // The html field holds plain text when the email has no HTML part, so check
        // the content type in the raw message.
        if (/^content-type:\s*text\/html/im.test(data || "")) return MESSAGE_HEAD + body;

        const pre = document.createElement("pre");
        pre.style.whiteSpace = "pre-wrap";
        pre.textContent = body;
        return MESSAGE_HEAD + pre.outerHTML;
    }

    async function openMessage(id) {
        openMessageId = id;
        try {
            const { message } = await queryMaildrop(MESSAGE_QUERY, { mailbox, id });
            if (openMessageId !== id) return; // Another message or address was chosen.
            if (!message) throw new Error("That message has been deleted.");
            element("messageSubject").textContent = message.subject || "(no subject)";
            element("messageFrom").textContent = "From: " + message.headerfrom;
            element("messageBody").srcdoc = messageDocument(message);
            messageView.hidden = false;
        } catch (error) {
            if (openMessageId === id) showError(error);
        }
    }

    function useMailbox(name) {
        mailbox = name;
        openMessageId = null;
        localStorage.setItem(STORAGE_KEY, name);
        element("inboxAddress").textContent = name + "@maildrop.cc";
        messageList.replaceChildren();
        messageView.hidden = true;
        latestRefresh++; // Ignore any response still on its way for the old address.
        requestRefresh();
    }

    element("copyAddressButton").addEventListener("click", () => copyText(mailbox + "@maildrop.cc", status));
    element("refreshButton").addEventListener("click", requestRefresh);
    element("newAddressButton").addEventListener("click", () => useMailbox(newMailboxName()));

    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) scheduleRefresh(0);
    });

    // Keep the same address across reloads, so a pending email isn't lost.
    useMailbox(localStorage.getItem(STORAGE_KEY) || newMailboxName());
}
