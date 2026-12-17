const picks = [
  "👽",
  "🎧",
  "🪩",
  "🐸",
  "😎",
  "🦊",
  "👻",
  "🤖",
  "🦄",
  "🐼",
  "🔥",
  "🪐",
];
let all;
export function picker() {
  return `<div class="picker"><span>Avatar</span><button type="button" class="selectedEmoji"><span id="avatarChoice"></span>Choose emoji <span aria-hidden="true">⌄</span></button><div class="emojiList" hidden><input type="search" placeholder="Search or paste an emoji" aria-label="Find emoji" autocomplete="off"><div class="emojiGrid"></div><button type="button" class="moreEmoji">Show more</button></div></div>`;
}
export function attachPicker(avatar) {
  const parent = document.querySelector(".picker");
  const open = parent.querySelector(".selectedEmoji"),
    choice = parent.querySelector("#avatarChoice"),
    list = parent.querySelector(".emojiList"),
    grid = parent.querySelector(".emojiGrid"),
    search = list.querySelector("input"),
    more = list.querySelector(".moreEmoji");
  choice.textContent = avatar;
  open.setAttribute("aria-expanded", "false");
  let limit = 126;
  function show(append = false) {
    const q = search.value.trim().toLowerCase();
    const items = all || picks.map((x) => [x, x]);
    const matches = q
      ? items.filter(
          ([emoji, label]) =>
            emoji.includes(q) || label.toLowerCase().includes(q),
        )
      : items;
    const rows = q
      ? matches
      : [
          ...picks.map((x) => items.find((row) => row[0] === x) || [x, x]),
          ...items.filter(([x]) => !picks.includes(x)),
        ];
    if (!append) grid.replaceChildren();
    for (const [emoji, label] of rows.slice(grid.childElementCount, limit)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = emoji;
      btn.title = label;
      btn.setAttribute("aria-pressed", String(emoji === choice.textContent));
      btn.onclick = () => {
        choice.textContent = emoji;
        list.hidden = true;
        open.setAttribute("aria-expanded", "false");
        open.focus();
      };
      grid.append(btn);
    }
    if (!rows.length) grid.textContent = "No matches";
    more.hidden = limit >= rows.length;
  }
  open.onclick = async () => {
    list.hidden = !list.hidden;
    open.setAttribute("aria-expanded", String(!list.hidden));
    if (list.hidden) return;
    show();
    if (!all)
      try {
        all = await (await fetch("/emojis")).json();
        show();
      } catch {
        more.hidden = false;
        more.textContent = "Reopen to retry";
      }
  };
  search.oninput = () => {
    grid.scrollTop = 0;
    limit = 126;
    show();
  };
  search.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      grid.querySelector("button")?.click();
    }
  };
  more.onclick = () => {
    limit += 126;
    show(true);
  };
  grid.onscroll = () => {
    if (
      !more.hidden &&
      grid.scrollTop + grid.clientHeight >= grid.scrollHeight - 4
    ) {
      limit += 126;
      show(true);
    }
  };
}
