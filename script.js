const NAME_LENGTH = 10;
const NAME_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

const form = document.getElementById("generatorForm");
const domainSelect = document.getElementById("domain");
const countInput = document.getElementById("count");
const results = document.getElementById("results");
const copyButton = document.getElementById("copyButton");
const statusText = document.getElementById("status");

let emails = [];

function randomName() {
    let name = "";
    for (let i = 0; i < NAME_LENGTH; i++) {
        name += NAME_CHARS[Math.floor(Math.random() * NAME_CHARS.length)];
    }
    return name;
}

function generateEmails() {
    // A Set guarantees there are no duplicates within a batch.
    const batch = new Set();
    while (batch.size < countInput.valueAsNumber) {
        batch.add(randomName() + "@" + domainSelect.value);
    }
    emails = [...batch];

    results.replaceChildren(...emails.map((email) => {
        const item = document.createElement("li");
        item.textContent = email;
        return item;
    }));
    copyButton.textContent = emails.length === 1 ? "Copy" : "Copy all";
    statusText.textContent = "";
}

async function copyText(text, statusElement) {
    try {
        await navigator.clipboard.writeText(text);
        statusElement.textContent = "Copied!";
    } catch {
        statusElement.textContent = "Couldn't copy. Select the text and copy it manually.";
    }
}

form.addEventListener("submit", (event) => {
    event.preventDefault();
    generateEmails();
});
copyButton.addEventListener("click", () => copyText(emails.join("\n"), statusText));

generateEmails();
