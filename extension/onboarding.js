/* The first run (onboarding.html). background.js opens it once, when Tracely
   is first installed. Drawn from the Figma page "Extension onboarding".

   FILE MAP
     answers    what the person has said so far, and where it is kept
     paper      their own paper on the right, filled in by each answer
     tracely    the extension's cards on that paper, copied from content.js
     screens    the question on the left, one function a screen
     moving     changing from one screen to the next
     the panel  the orange behind the paper, and its size

   What it changes in the extension, and nothing else:
     prefs.citeStyle   the citation style they pick
     docsEnabled       only after Turn it on for Docs, whose screen says what
                       is sent and why first (the Web Store asks for that)
   The name never leaves this tab: it is kept in sessionStorage, which the
   browser clears with the tab. "How did you find Tracely?" is counted on the
   server as one of a fixed set of words, with nothing about who said it. */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const q = $("q"), sheets = $("sheets"), page1 = $("page1"), page2 = $("page2"), layer = $("tracely");
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** An element. Text only ever goes in as text, so a typed name is never markup. */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs ?? {})) {
      if (v == null || v === false) continue;
      if (k === "on") for (const [type, fn] of Object.entries(v)) el.addEventListener(type, fn);
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...kids.flat().filter((k) => k != null && k !== false && k !== ""));
    return el;
  }
  function icon(id, cls) {
    const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), use = document.createElementNS(ns, "use");
    if (cls) svg.setAttribute("class", cls);
    svg.setAttribute("aria-hidden", "true");
    use.setAttribute("href", `#${id}`);
    svg.append(use);
    return svg;
  }

  /* ── answers ──────────────────────────────────────────────────────────── */

  const KEY = "tracely.onboarding";
  const SCREENS = ["signin", "name", "role", "style", "write", "caught", "fixed", "heard", "docs", "ready"];
  const me = { step: "signin", signedIn: false, first: "", last: "", role: "", style: "", fixed: false, cited: false, heard: "", on: false };
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "{}");
    for (const k of Object.keys(me)) if (typeof kept[k] === typeof me[k]) me[k] = kept[k];
  } catch { /* nothing kept, or storage is off: start at the beginning */ }
  if (!SCREENS.includes(me.step)) me.step = "signin";
  function keep(patch) {
    Object.assign(me, patch);
    try { sessionStorage.setItem(KEY, JSON.stringify(me)); } catch { /* a reload then starts over */ }
  }

  /** Ask the worker. Null when it can't answer. */
  const ask = (msg) => new Promise((done) => {
    try { chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; done(r ?? null); }); } catch { done(null); }
  });
  async function saveCiteStyle(citeStyle) {
    try {
      const { prefs } = await chrome.storage.local.get("prefs");
      await chrome.storage.local.set({ prefs: { ...(prefs && typeof prefs === "object" ? prefs : {}), citeStyle } });
    } catch { /* Settings still has it, on "Match each Doc" */ }
  }

  const tidy = (s) => s.replace(/\s+/g, " ").trim();
  const fullName = () => tidy(`${me.first} ${me.last}`);

  // [id, title, what they write, how step 4 says it, the style it starts on, their paper's label, APA's label]
  const ROLES = [
    ["student", "Student", "Essays and papers", "You're a student, so we started you on MLA.", "mla", "Student essay", "Unpublished student essay"],
    ["teacher", "Teacher", "Lessons and handouts", "You're a teacher, so we started you on MLA.", "mla", "Class handout", "Class handout"],
    ["researcher", "Researcher", "Studies and reviews", "You're a researcher, so we started you on APA.", "apa", "Working paper", "Unpublished manuscript"],
    ["journalist", "Journalist", "Stories and scripts", "You're a journalist, so we started you on Chicago.", "chicago", "Draft article", "Draft article"],
    ["professional", "Professional", "Reports and memos", "You write reports, so we started you on APA.", "apa", "Report", "Unpublished report"],
    ["other", "Something else", "Any other writing", "We started you on MLA.", "mla", "Essay", "Unpublished essay"],
  ];
  const role = () => ROLES.find((r) => r[0] === me.role) ?? ROLES[0];
  const STYLES = [
    ["mla", "MLA 9", "Usually for English class"],
    ["apa", "APA 7", "Usually for psychology and science"],
    ["chicago", "Chicago", "Usually for history class"],
  ];
  const style = () => (STYLES.some((s) => s[0] === me.style) ? me.style : role()[4]);
  const styleName = (id = style()) => STYLES.find((s) => s[0] === id)[1];
  const HEADINGS = { mla: "Works Cited", apa: "References", chicago: "References" }; // content.js REF_HEADINGS
  // [the server's word for it (lib/onboard.js STEPS), the button, how a list of sources names it, whether that is a title]
  const FOUND = [
    ["heard_instagram", "Instagram", "Instagram", true],
    ["heard_tiktok", "TikTok", "TikTok", true],
    ["heard_youtube", "YouTube", "YouTube", true],
    ["heard_google", "Google", "Google", true],
    ["heard_ai", "An AI chatbot", "An AI chatbot", false],
    ["heard_friend", "A friend", "A friend", false],
    ["heard_teacher", "A teacher", "A teacher", false],
    ["heard_other", "Somewhere else", "Somewhere else", false],
  ];

  /* ── paper ────────────────────────────────────────────────────────────── */

  const NOW = new Date(), DAY = NOW.getDate(), YEAR = NOW.getFullYear();
  const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][NOW.getMonth()];
  const MLA_MONTH = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."][NOW.getMonth()];
  const TITLE = "Who Is the Real Monster?";
  const WIKI_URL = "en.wikipedia.org/wiki/Frankenstein%27s_monster";
  const WRONG = "Frankenstein is the name of the monster in the book";
  const RIGHT = "Frankenstein is the man who made the monster, and the monster has no name";
  const i = (text) => h("em", null, text);
  const initials = (given) => given.split(" ").filter(Boolean).map((w) => `${[...w][0].toUpperCase()}.`).join(" ");
  const dot = (s) => (/[.?!]$/.test(s) ? s : `${s}.`);
  /** How a list of sources starts with this person: "Rivera, Dana." or "Rivera, D." */
  const credit = (s) => dot([me.last, s === "apa" && me.last ? initials(me.first) : me.first].filter(Boolean).join(", "));

  /** The entry of step 4: their own paper, or Mary Shelley's without a last name. */
  function ownWork(s) {
    if (!me.last) {
      const book = "Frankenstein; or, The Modern Prometheus";
      return {
        title: book, sub: "Mary Shelley · 1818", marker: { mla: "(Shelley)", apa: "(Shelley, 1818)", chicago: "(Shelley 1818)" }[s],
        entry: () => ({ mla: ["Shelley, Mary. ", i(book), ". Lackington, 1818."], apa: ["Shelley, M. (1818). ", i(book), ". Lackington."], chicago: ["Shelley, Mary. 1818. ", i(book), ". Lackington."] }[s]),
      };
    }
    const kind = role()[5], by = credit(s);
    return {
      title: TITLE, sub: `${kind} · ${YEAR}`, marker: { mla: `(${me.last})`, apa: `(${me.last}, ${YEAR})`, chicago: `(${me.last} ${YEAR})` }[s],
      entry: () => ({ mla: [`${by} “${TITLE}” ${YEAR}. ${kind}.`], apa: [`${by} (${YEAR}). `, i("Who is the real monster?"), ` [${role()[6]}].`], chicago: [`${by} ${YEAR}. “${TITLE}” ${kind}.`] }[s]),
    };
  }
  const wikiEntry = (s) => ({
    mla: ["“Frankenstein’s Monster.” ", i("Wikipedia"), `, Wikimedia Foundation, ${WIKI_URL}.`],
    apa: ["Frankenstein’s monster. (n.d.). In ", i("Wikipedia"), `. https://${WIKI_URL}`],
    chicago: [`Wikipedia. n.d. “Frankenstein’s Monster.” https://${WIKI_URL}.`],
  }[s]);
  const wikiMarker = (s) => ({ mla: "(“Frankenstein’s Monster”)", apa: "(“Frankenstein’s Monster,” n.d.)", chicago: "(Wikipedia n.d.)" }[s]);
  function foundEntry(s, [, , where, isTitle]) {
    const by = fullName() ? `${credit(s)} ` : "", at = isTitle && s !== "apa" ? i(where) : where;
    return {
      mla: [`${by}“How I Found Tracely.” `, at, `, ${DAY} ${MLA_MONTH} ${YEAR}.`],
      apa: [...(by ? [`${by}(${YEAR}, ${MONTH} ${DAY}). `, i("How I found Tracely")] : [i("How I found Tracely"), `. (${YEAR}, ${MONTH} ${DAY})`]), `. ${where}.`],
      chicago: [`${by}${by ? `${YEAR}. ` : ""}“How I Found Tracely.” `, at, `, ${MONTH} ${DAY}, ${YEAR}.`],
    }[s];
  }

  const you = () => h("span", { class: "me" });
  const blank = (text) => h("span", { class: "blank" }, text);
  const fresh = (kids, sweep = false) => h("span", { class: `fresh${sweep ? " sweep" : ""}` }, kids);
  const line = (...kids) => h("p", null, ...kids);
  // A list on a page of its own is page 2; the paper itself is page 1.
  const running = (n) => tidy(`${me.last || me.first} ${n}`);

  /** The paper. `v`: at (whose line the cursor is on), date, title, body (its last sentence). */
  function drawPaper(v = {}) {
    const name = fullName(), typed = v.at === "name" && Boolean(name);
    page1.replaceChildren(
      h("div", { class: "run" }, typed ? fresh(running(1)) : running(1)),
      name ? line(typed ? fresh(name) : name, v.at === "name" && you()) : line(v.at === "name" && you(), blank("Your name")),
      ...(["", "student"].includes(me.role) ? [line(blank("Your teacher")), line(blank("Your class"))] : []),
      v.date ? line(v.date, v.at === "date" && you()) : line(blank("Today's date")),
      h("p", { class: "mid" }, v.body ? TITLE : blank("Your title")),
      ...(v.body ? [h("p", { class: "body" }, "Mary Shelley started ", i("Frankenstein"), " when she was eighteen. It began when she and her friends agreed to each write a ghost story. The first edition came out without her name on it. ", v.body)] : []),
    );
    $("docName").textContent = ["signin", "name"].includes(me.step) ? "Untitled document" : "My essay";
    $("face").textContent = [...(me.first || me.last)][0]?.toUpperCase() ?? "?";
  }
  function drawList(s, ...entries) {
    page2.replaceChildren(h("div", { class: "run" }, running(2)), h("p", { class: "mid" }, HEADINGS[s]), ...entries.map((e) => h("p", { class: "entry" }, e)));
  }
  const today = () => `${DAY} ${MONTH} ${YEAR}`;
  /** Their paper's last sentence as they have left it. */
  const lastSentence = () => (me.fixed ? [RIGHT, me.cited ? ` ${wikiMarker(style())}` : "", "."] : [`${WRONG}.`]);

  /* Where the page sits in the window: `top` is the place of page 1's own top
     edge. Papers that aren't a student's have two lines fewer, so their
     sentence is brought to the same place. */
  let scrolled = 134, slides = false; // slides: the page is on its way, so a card waits for it
  const LIST = 62 - 1112;
  function scrollTo(top, bar = 0) {
    slides = Math.abs(top - scrolled) > 40;
    scrolled = top;
    sheets.style.transform = `translateY(${top}px)`;
    $("bar").style.transform = `translateY(${bar}px)`;
  }
  const paperAt = (top) => Math.min(134, top + (["", "student"].includes(me.role) ? 0 : 64));

  /** Type an element's own text into it, a letter at a time. */
  async function typeOut(el, ms) {
    if (still()) return;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), texts = [];
    while (walk.nextNode()) texts.push([walk.currentNode, [...walk.currentNode.data]]);
    for (const [node] of texts) node.data = "";
    for (const [node, letters] of texts) for (const letter of letters) { node.data += letter; await wait(ms); }
  }

  /* ── tracely ──────────────────────────────────────────────────────────── */

  const mark = (cls) => icon("mark", cls);
  function launcher(badge) {
    const looking = badge === "…", el = h("div", { class: "x x-launch", "aria-hidden": "true" }, mark("m"));
    if (looking) {
      const ns = "http://www.w3.org/2000/svg", ring = document.createElementNS(ns, "svg");
      ring.setAttribute("class", "ring");
      ring.setAttribute("viewBox", "0 0 68 68");
      for (const cls of ["", "arc"]) {
        const c = document.createElementNS(ns, "circle");
        for (const [k, v] of [["cx", 34], ["cy", 34], ["r", 32.5], ["class", cls]]) c.setAttribute(k, v);
        ring.append(c);
      }
      el.append(ring);
    }
    if (badge) el.append(h("em", { class: looking ? "look" : "" }, badge));
    return el;
  }
  const btn = (cls, text, click) => h("button", { type: "button", class: cls, on: { click } }, text);
  const cardOf = (colour, head, ...body) => {
    const tip = h("div", { class: "x-tip" }), ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), up = document.createElementNS(ns, "path");
    svg.setAttribute("viewBox", "0 0 16 10");
    for (const [k, v] of [["d", "M1 10 8 2.4 15 10"], ["fill", colour], ["stroke", "#000"], ["stroke-width", "2"]]) up.setAttribute(k, v);
    svg.append(up);
    tip.append(svg);
    return h("div", { class: "x x-card", role: "group", "aria-label": "Tracely's card" }, tip, h("div", { class: "x-in" }, head, h("div", { class: "x-body" }, ...body)));
  };
  const source = (cls) => h("div", { class: `x-src${cls ? ` ${cls}` : ""}` }, h("b", { "aria-hidden": "true" }, "W"), "en.wikipedia.org · Frankenstein's monster");

  const wrongCard = () => cardOf("#d93636",
    h("div", { class: "x-head band" }, icon("notequal"), "Contradicted", mark("m")),
    h("div", { class: "x-two" },
      h("div", null, h("small", null, "You wrote"), h("s", null, `${WRONG}.`)),
      h("div", { class: "fact" }, h("small", null, "In fact"), "Frankenstein made the monster, which has no name.")),
    source(),
    h("div", { class: "x-acts" }, btn("go", "Fix it", fixIt), btn("no", "Dismiss", () => go("heard"))));
  const citeCard = () => cardOf("#fff",
    h("div", { class: "x-head" }, icon("needs"), "Needs a citation", mark("m")),
    source("ink"),
    h("p", { class: "x-says" }, "The source says: “Mary Shelley's original novel does not give the character a specific name.”"),
    h("div", { class: "x-acts" }, btn("go", "Cite in doc", citeIt), btn("no", "Dismiss", () => go("heard"))));
  let previewing = false;
  function listCard() {
    const s = style(), work = ownWork(s);
    return cardOf("#fff",
      h("div", { class: "x-head" }, h("i", { class: "x-dot" }), "1 source found", h("span", { class: "x-chip" }, styleName()), mark("m")),
      h("div", { class: "x-work" }, icon("work"), h("div", null, h("strong", null, work.title), h("span", null, work.sub))),
      h("div", { class: "x-styles" }, "Style", STYLES.map(([id, label]) => {
        const b = btn("", id === "chicago" ? "Chicago 17" : label, () => pickStyle(id, true));
        b.setAttribute("aria-pressed", String(id === s));
        return b;
      })),
      previewing && h("div", { class: "x-will" }, h("small", null, "Will be inserted"), h("div", null, work.marker), h("div", null, work.entry())),
      h("div", { class: "x-acts" }, btn("go", "Cite in doc", useStyle), btn("alt", previewing ? "Hide preview" : "Preview", () => { previewing = !previewing; drawStyle(false); })));
  }
  function askCard() {
    return h("div", { class: "x x-ask", role: "group", "aria-label": "Tracely's card" },
      h("div", { class: "who", style: "--m1:#ff5900;--m2:#ff5900" }, mark(), "Tracely"),
      h("strong", null, "Check this document with Tracely?"),
      h("div", { class: "two" }, btn("", "Turn on for Google Docs", turnOn), btn("", "Not now", notNow)),
      h("div", { class: "says" }, SENDS, h("a", { href: PRIVACY, target: "_blank", rel: "noopener" }, "Privacy")));
  }
  const pill = (click) => h(click ? "button" : "div", { class: "x x-pill", type: click && "button", "aria-hidden": !click && "true", style: "--m1:#ff9f45;--m2:#f0601c", on: click ? { click } : null }, mark(), "Turn on Tracely for Docs");

  /** A card under the words it is about: below their line, its pointer near their start. */
  function hang(card, words, inset, held = false) {
    layer.append(card);
    if (held) card.style.animation = "none"; // redrawn in place, not opened again
    else if (slides) card.style.animationDelay = "560ms";
    const box = sheets.getBoundingClientRect(), rects = words.getClientRects(), first = rects[0], last = rects[rects.length - 1];
    if (!first) return;
    const bottom = (last.top + last.height / 2 - box.top) / scale + (words.localName === "p" ? last.height / scale / 2 : 16);
    const over = Math.max(0, scrolled + bottom + card.offsetHeight - 552);
    if (over) scrollTo(scrolled - over);
    card.style.left = `${Math.min(668, Math.max(12, 111.5 + (first.left - box.left) / scale - inset))}px`;
    card.style.top = `${scrolled + bottom}px`;
  }

  /* ── screens ──────────────────────────────────────────────────────────── */

  const SENDS = "Sends your Docs' text to Tracely to check the facts.";
  const TERMS = "https://www.jointracely.com/terms/", PRIVACY = "https://www.jointracely.com/privacy/";
  const p = (cls, ...kids) => h("p", { class: cls }, ...kids);
  const row = (...kids) => h("div", { class: "row" }, ...kids);
  const out = (href, text) => h("a", { href, target: "_blank", rel: "noopener" }, text);

  /** Each screen draws its paper and answers { head, kids, back }; `then` runs once it is on. */
  const DRAW = {
    signin() {
      drawPaper({ at: "name" });
      scrollTo(134);
      layer.replaceChildren();
      const google = h("button", { type: "button", class: "google", on: { click: signIn } }, icon("g"), h("span", null, "Continue with Google"));
      return {
        head: "Welcome to Tracely.\nLet's get you started.",
        kids: [google, h("div", { class: "trouble", role: "status", hidden: true }),
          p("terms", "By continuing, you agree to our ", out(TERMS, "Terms"), " and ", out(PRIVACY, "Privacy Policy"), ".", h("br"), "Under 18? You need a parent or guardian's permission.")],
      };
    },

    name() {
      drawPaper({ at: "name" });
      scrollTo(134);
      layer.replaceChildren();
      const field = (key, label, auto) => h("label", { class: "field" }, label,
        h("input", { type: "text", name: key, value: me[key], maxlength: 40, autocomplete: auto, autocapitalize: "words", spellcheck: "false",
          on: { input: (e) => { keep({ [key]: tidy(e.target.value) }); drawPaper({ at: "name" }); } } }));
      const form = h("form", { on: { submit: (e) => { e.preventDefault(); go("role"); } } },
        h("div", { class: "fields" }, field("first", "First name", "given-name"), field("last", "Last name, if you like", "family-name")),
        row(h("button", { class: "btn" }, "That's me"), h("span", { class: "small" }, "or press Enter")));
      return { head: "What goes at the top of your paper?", kids: [p("", "Your first name is enough."), form], back: me.signedIn ? "" : "signin", focus: () => form.querySelector("input") };
    },

    role() {
      const wasRole = me.role;
      drawPaper({ date: today(), at: "date" });
      scrollTo(paperAt(62), 13);
      layer.replaceChildren();
      const spot = [...page1.querySelectorAll("p")].find((el) => el.querySelector(".me"));
      const typed = fresh(today());
      spot.firstChild.replaceWith(typed);
      return {
        head: `Nice to meet you${me.first ? `,\n${me.first}` : ""}.\nWhat do you do?`,
        kids: [p("", "This helps us set up your citations."), h("div", { class: "options" }, ROLES.map(([id, title, sub]) =>
          h("button", { type: "button", class: `opt${id === wasRole ? " on" : ""}`, on: { click: (e) => choose(e.currentTarget, async () => {
            if (id !== me.role) keep({ role: id, style: "" }); // a new answer starts on its own style
            await wait(260);
            go("style");
          }) } }, h("strong", null, title), h("span", null, sub))))],
        back: "name",
        then: async () => { typeOut(typed, 34); },
      };
    },

    style() {
      previewing = false;
      drawPaper({ date: today() });
      const options = h("div", { class: "options one", role: "radiogroup", "aria-label": "Citation style" }, STYLES.map(([id, title, sub]) =>
        h("label", { class: "opt", "data-style": id }, h("input", { type: "radio", name: "style", value: id, on: { change: () => pickStyle(id) } }), h("strong", null, title), h("span", null, sub))));
      const kids = [p("", role()[3]), options, row(h("button", { type: "button", class: "btn", id: "useStyle", on: { click: useStyle } }), btn("link", "Match each Doc instead", () => useStyle("match")))];
      const whose = me.last ? "yourself" : "Mary Shelley";
      return { head: me.first ? `${me.first}, meet ${whose} in a bibliography.` : `Meet ${whose} in a bibliography.`, kids, back: "role", placed: () => drawStyle(true) };
    },

    write() {
      keep({ fixed: false, cited: false });
      const said = h("span", { class: "claim keep" }), words = h("span", null, `${WRONG}.`);
      said.append(words);
      drawPaper({ date: today(), body: h("span", null, said, h("i", { class: "caret" })) });
      scrollTo(paperAt(-69), 18);
      layer.replaceChildren(launcher());
      if (!still()) words.style.display = "none";
      return {
        head: "You write.\nTracely checks.", kids: [p("", "It looks up your facts every few seconds.")], back: "style",
        then: async () => {
          await wait(850);
          words.style.display = "";
          await typeOut(words, 27);
          await wait(420);
          said.classList.add("look", "sweep");
          layer.replaceChildren(launcher("…"));
          await wait(1900);
          go("caught");
        },
      };
    },

    caught() {
      keep({ fixed: false, cited: false });
      const said = h("span", { class: "claim wrong sweep" }, `${WRONG}.`);
      drawPaper({ date: today(), body: said });
      scrollTo(paperAt(-69), 18);
      layer.replaceChildren(launcher("1"));
      hang(wrongCard(), said, 18.8);
      return {
        head: "Frankenstein isn't\nthe monster.",
        kids: [p("", "He's the scientist who made it."),
          p("", h("b", { class: "red" }, "Red"), " means a source says otherwise. ", h("b", { class: "blue" }, "Blue"), " means it needs a source."),
          p("small", "Press Fix it on the card.")],
        back: "style",
      };
    },

    fixed() {
      keep({ fixed: true, cited: false });
      const said = h("span", { class: "claim cite sweep" }, `${RIGHT}.`);
      drawPaper({ date: today(), body: said });
      scrollTo(paperAt(-69), 18);
      layer.replaceChildren(launcher("1"));
      hang(citeCard(), said, 18.8);
      return {
        head: "Fixed. Now\nback it up.",
        kids: [p("", "It still needs a source, and Tracely found one."), p("small tight", "Press Cite in doc on the card.")],
        back: "caught",
      };
    },

    heard() {
      const s = style();
      drawPaper({ date: today(), body: h("span", null, lastSentence()) });
      const show = (found, typed) => {
        const entry = found ? fresh(foundEntry(s, found), !typed) : h("span", null, you(), blank("Your source"));
        drawList(s, ...(me.cited ? [wikiEntry(s)] : []), [entry, found && you()].filter(Boolean));
        return entry;
      };
      show(FOUND.find((f) => f[0] === me.heard), true);
      scrollTo(LIST, 13);
      layer.replaceChildren();
      return {
        head: "Your turn.\nWhat's your source?",
        kids: [p("", "How did you find Tracely?"), h("div", { class: "options" }, FOUND.map((found) =>
          h("button", { type: "button", class: `opt plain${found[0] === me.heard ? " on" : ""}`, on: { click: (e) => choose(e.currentTarget, async () => {
            if (found[0] !== me.heard) {
              keep({ heard: found[0] });
              ask({ type: "tracely-api", path: "/api/onboard/event", body: { step: found[0], src: "extension" } });
            }
            await typeOut(show(found, true), 13);
            await wait(520);
            go("docs");
          }) } }, found[1])))],
        back: me.fixed ? "fixed" : "caught",
      };
    },

    docs() {
      drawPaper({ date: today(), body: h("span", null, lastSentence()) });
      scrollTo(paperAt(-69), 23);
      const asks = askCard();
      if (slides) asks.style.animationDelay = "420ms";
      layer.replaceChildren(pill(), asks);
      return {
        head: "It's off until\nyou say so.",
        kids: [p("", SENDS), row(btn("btn", "Turn it on for Docs", turnOn), btn("link", "Not now", notNow)), h("div", { class: "trouble", role: "status", hidden: true })],
        back: "heard",
      };
    },

    ready() {
      drawPaper({ date: today(), body: h("span", null, lastSentence()) });
      scrollTo(paperAt(me.on ? 62 : -69), me.on ? 13 : 23);
      layer.replaceChildren(me.on ? launcher() : pill(() => go("docs")));
      const keys = h("div", { class: "keys", hidden: true });
      return {
        head: me.on ? `Go write something good${me.first ? `, ${me.first}` : ""}.` : "Ready when you are.",
        kids: [p("", me.on ? "Tracely is on in Google Docs." : "To turn it on, open any Doc and press Turn on Tracely for Docs."),
          row(h("a", { class: "btn", href: "https://docs.google.com/document/create" }, "Open a new Google Doc"), h("a", { class: "link", href: "https://docs.google.com/document/u/0/" }, "Open one I've started")),
          keys],
        back: "docs",
        then: async () => {
          const set = me.on ? (await ask({ type: "tracely-shortcut" }))?.key : "";
          if (!set) return; // no shortcut set in Chrome: nothing to teach
          keys.replaceChildren(...(set.includes("+") ? set.split("+") : [...set]).map((k) => h("kbd", null, k)), h("span", null, "opens the Tracely panel"));
          keys.hidden = false;
        },
      };
    },
  };

  /* What the buttons do. */

  async function signIn() {
    const button = q.querySelector(".google"), label = button.querySelector("span"), note = q.querySelector(".trouble");
    button.disabled = true;
    label.textContent = "Waiting for Google…";
    note.hidden = true;
    const mine = run, r = await ask({ type: "tracely-signIn" });
    if (r?.ok) { keep({ signedIn: true }); go("name"); return; }
    if (mine !== run) return;
    button.disabled = false;
    label.textContent = "Continue with Google";
    note.replaceChildren(
      p("trouble", /cancel|did not approve|closed/i.test(r?.message ?? "") ? "You closed Google's window before signing in." : "Google couldn't sign you in. Some schools block this, so try a personal account."),
      btn("link", "Continue without an account", () => go("name")));
    note.hidden = false;
  }

  /** One press on one answer: it turns navy, and the rest stop taking presses. */
  function choose(button, then) {
    const all = [...button.parentElement.children];
    if (all.some((b) => b.dataset.taken)) return;
    for (const b of all) { b.classList.toggle("on", b === button); b.dataset.taken = "1"; }
    then();
  }

  function pickStyle(id, fromCard) {
    keep({ style: id });
    drawStyle(false);
    if (fromCard) layer.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }); // the card was redrawn under the press
  }
  function drawStyle(first) {
    const s = style();
    const entry = fresh(ownWork(s).entry(), !first);
    drawList(s, [entry]);
    scrollTo(LIST, 98);
    layer.replaceChildren();
    hang(listCard(), entry.parentElement, 1.2, !first);
    for (const o of q.querySelectorAll("[data-style]")) {
      o.classList.toggle("on", o.dataset.style === s);
      o.querySelector("input").checked = o.dataset.style === s;
    }
    if ($("useStyle")) $("useStyle").textContent = `Use ${styleName()}`;
  }
  function useStyle(choice) {
    keep({ style: style() });
    saveCiteStyle(choice === "match" ? "match" : style());
    go("write");
  }

  /* Fix it: the card goes, and the sentence is typed again as it should be. */
  async function fixIt() {
    if (me.step !== "caught" || layer.dataset.busy) return;
    layer.dataset.busy = "1";
    const words = page1.querySelector(".claim");
    layer.replaceChildren(launcher());
    words.className = "claim";
    words.textContent = `${RIGHT}.`;
    await typeOut(words, 11);
    await wait(160);
    go("fixed");
  }
  /* Cite in doc: the citation goes into the sentence, then the list it belongs to. */
  async function citeIt() {
    if (me.step !== "fixed" || layer.dataset.busy) return;
    layer.dataset.busy = "1";
    keep({ cited: true });
    const words = page1.querySelector(".claim"), cite = fresh(wikiMarker(style()));
    words.className = "";
    words.replaceChildren(`${RIGHT} `, cite, ".");
    layer.replaceChildren(launcher());
    await typeOut(cite, 18);
    await wait(700);
    go("heard");
  }

  async function turnOn() {
    try {
      await chrome.storage.local.set({ docsEnabled: true });
    } catch {
      const note = q.querySelector(".trouble");
      note.replaceChildren(p("trouble", "That didn't save. Press it once more."));
      note.hidden = false;
      return;
    }
    keep({ on: true });
    go("ready");
  }
  async function notNow() {
    if (me.on) { try { await chrome.storage.local.set({ docsEnabled: false }); } catch { /* Settings has the switch */ } }
    keep({ on: false });
    go("ready");
  }

  /* ── moving ───────────────────────────────────────────────────────────── */

  // Every change of screen cancels whatever the last one was still doing.
  let run = 0;
  const wait = (ms) => new Promise((ok) => { const mine = run; setTimeout(() => { if (mine === run) ok(); }, ms); });
  const STEP_OF = { signin: 0, name: 1, role: 2, style: 3, write: 4, caught: 4, fixed: 4, heard: 5, docs: 6, ready: 7 };

  function headline(text) {
    const el = h("h1", { tabindex: "-1" });
    let n = 0;
    text.split("\n").forEach((l, at) => {
      if (at) el.append("\n");
      l.split(" ").forEach((word, k) => { if (k) el.append(" "); el.append(h("span", { class: "w", style: `--i:${n++}` }, word)); });
    });
    return [el, n];
  }

  async function go(step, first = false) {
    run++;
    keep({ step });
    delete layer.dataset.busy;
    const s = DRAW[step]();
    if (!first && !still()) { q.classList.add("leaving"); await wait(140); }
    const [head, words] = headline(s.head);
    s.kids.forEach((kid, k) => kid.style.setProperty("--i", words + k));
    q.replaceChildren(head, ...s.kids);
    q.classList.remove("leaving");
    q.classList.add("moving");
    q.parentElement.scrollTop = 0;
    s.placed?.();

    const at = STEP_OF[step];
    $("steps").hidden = at === 0;
    $("steps").setAttribute("aria-label", `Step ${at + 1} of 8`);
    $("steps").replaceChildren(...Object.keys({ ...Array(8).fill(0) }).map((k) => h("i", { class: k < at ? "done" : Number(k) === at ? "now" : "" })));
    $("back").hidden = !s.back;
    $("back").onclick = () => go(s.back);
    if (!first) (s.focus?.() ?? head).focus({ preventScroll: true });
    s.then?.();
    await wait(1300);
    q.classList.remove("moving"); // or its last frame would hold over the buttons' own movement
  }

  /* ── the panel ────────────────────────────────────────────────────────── */

  // The orange's characters, row by row, as Figma has them. They wave slowly
  // round this, and gather under the mouse, as the website's do (its weave()).
  const GRID = [
    "%ooXXx+x-+-|   -  ---++x+xxxXxxxxxXx+xxxx+++xxxoXoX%%§%§@@§@§@@%§§%§o%%",
    "%o%oXxx+--- -|   |---+x+++XxXxXXXxX+x++x+++xXxXXXoo%%§o%%§%%§%§§%%ooX%X",
    "ooXXxx+-+|-    |  --+++x+XXxxxxxxxx+++x++x++xXXxXoXX%o%%§§§%%%%ooooXooX",
    "oXXXXX+--|    |-  -+-+x+xxxxXXxXxx+xxx+x+x+x+++xxxXXXo%%%%§oo%%o%XXXXox",
    "%oooXxx+-|| || |  |++-+xxXxxxxxXX+x++x+x+x+x+++x+xXoooooXo%o%o%XXXXxxX+",
    "%%XXXx+++-|       |----x++XxXxxx+xX+++-x-+--+-++++xXxXooooXXoXXoXxxxxXx",
    "ooXxX+x++-  |     ---+-xxxXxx+xxxXx++++-+-+++--+++x+x+XxoXXXoXooXxXX+x+",
    "XXXXXxx+||-  |  | -|||--x++++X++x++x+-++|-||-|--|-+-+xx+xxXXXxxxxX+X++x",
    "oXoXX+++-|  |||  |  -|||--xx+xxxxx++-++|--|- -  ||--+--x+x++XXxXxxxX+++",
    "xXXx++x+-|  |         ---++--+x+--++--+---||| ||| -  --+-++x+XXXxXXXxx+",
    "xxx+x+++-              |  -|--+----||--| |         | -||-+-++x+++xxxX+x",
    "++xxx-+-- |                | |||-||-||| |              |-+-+x++xxxxxXxx",
    "+-++--|-|                   ||  -  -|-| | |           |- -++-xxXxxxxXxX",
    "---|--|  |                     |   ---  ||            | |-|--xxxxxxXxxX",
    " ||                                |  |                  -||++-+++xxxXo",
    "                                     | |   ||              |---+x++xXXx",
    "                                         |              ||  ----xx+xxXX",
    "                                      |    -  | |      |   --|-+++xxxXX",
    "                                     | || -   || |      | | -|--+-x++xX",
    "                                       |   -                |  |---x+x+",
    "                                        | |  -                -||------",
    "                                        - -  || |              | |||---",
    "                                       || ||                     |  -|-",
    "                                       |  |                      |  --",
    "                                                                   |  |",
  ];
  const MARKS = "|-+xXo%§@", SHOWS = [.27, .34, .48, .56, .7, .84, .9, .96, .97]; // thin to dense
  const NONE = -2.6; // no character here, and too far down for a wave to bring one up
  // How dense each spot is at rest: its own character, softened by the ones round it.
  const LAY = (() => {
    const rows = [GRID[1], ...GRID], own = (r, c) => { const at = MARKS.indexOf(rows[Math.max(0, r)]?.[c] ?? " "); return at < 0 ? NONE : at + .5; };
    return rows.map((_, r) => Array.from({ length: 71 }, (__, c) => {
      let near = 0;
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) near += own(r + i, Math.min(70, Math.max(0, c + j))) / 9;
      return own(r, c) * .75 + near * .25;
    }));
  })();
  const pad = $("field"), paint = pad.getContext("2d"), mouse = { x: 0, y: 0, tx: 0, ty: 0, heat: 0, goal: 0 }; // in characters
  let gap = 0, fine = 1, cell = 0, stamps = null, clock = 0;

  // Each character is drawn once, then stamped where it is needed.
  function cutField(w, tall) {
    fine = Math.min(2, devicePixelRatio || 1);
    gap = w / 71.1;
    cell = Math.ceil(gap * fine) + 2;
    pad.width = Math.round(w * fine);
    pad.height = Math.round(tall * fine);
    stamps = h("canvas", { width: MARKS.length * cell, height: cell });
    const g = stamps.getContext("2d");
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#fff";
    [...MARKS].forEach((c, i) => {
      g.font = `${i > 3 ? 700 : 600} ${gap * fine * (i > 3 ? .864 : .818)}px Consolas, Menlo, "DejaVu Sans Mono", monospace`;
      g.fillText(c === "x" ? "×" : c === "X" ? "x" : c, (i + .5) * cell, cell / 2);
    });
    drawField();
  }
  function drawField() {
    const step = gap * fine, t = clock;
    paint.clearRect(0, 0, pad.width, pad.height);
    for (let r = 0; r <= pad.height / step + 1; r++) for (let c = 0; c < 71; c++) {
      const dx = c + .42 - mouse.x, dy = r - .04 - mouse.y;
      const rest = (LAY[r]?.[c] ?? NONE) + mouse.heat * 7.3 * Math.exp(-(dx * dx + dy * dy) / 81);
      if (rest < -2.5) continue;
      const own = Math.abs(Math.sin(c * 127.1 + r * 311.7) * 43758.5453) % 1;
      const full = rest + 1.2 * Math.sin(c * .2 + t * .5 + 1.4 * Math.sin(r * .17 - t * .27)) + .8 * Math.sin(r * .33 - t * .4 + c * .07) + .45 * Math.sin(t * .8 + own * 6.3);
      if (full < 0) continue;
      const i = Math.min(8, Math.floor(full)), a = Math.min(8, Math.max(0, full - .5)), low = Math.floor(a);
      paint.globalAlpha = SHOWS[low] + (a - low) * (SHOWS[Math.min(8, low + 1)] - SHOWS[low]);
      paint.drawImage(stamps, i * cell, 0, cell, cell, Math.round((c + .42) * step - cell / 2), Math.round((r - .04) * step - cell / 2), cell, cell);
    }
  }
  // About fourteen pictures a second, none while the tab is hidden. With motion
  // reduced they only answer the mouse.
  function wakeField() {
    const calm = still(), room = $("panel");
    let last = performance.now();
    const tick = (now) => {
      setTimeout(() => requestAnimationFrame(tick), 60);
      clock += Math.min(.2, (now - last) / 1000);
      last = now;
      mouse.heat += (mouse.goal - mouse.heat) * .2;
      mouse.x += (mouse.tx - mouse.x) * .4;
      mouse.y += (mouse.ty - mouse.y) * .4;
      drawField();
    };
    room.addEventListener("pointermove", (e) => {
      const box = pad.getBoundingClientRect();
      mouse.tx = (e.clientX - box.left) / gap;
      mouse.ty = (e.clientY - box.top) / gap;
      if (calm || mouse.heat < .05) { mouse.x = mouse.tx; mouse.y = mouse.ty; }
      mouse.goal = 1;
      if (calm) { mouse.heat = 1; drawField(); }
    });
    room.addEventListener("pointerleave", () => {
      mouse.goal = 0;
      if (calm) { mouse.heat = 0; drawField(); }
    });
    if (!calm) requestAnimationFrame(tick);
  }

  // The Google Docs window is drawn at 1000 x 562.5 and scaled to the panel.
  let scale = .72, fitted = "";
  function fit() {
    const w = $("panel").clientWidth, tall = $("panel").clientHeight, size = [w, tall, devicePixelRatio].join();
    if (!w || !tall || size === fitted) return;
    fitted = size;
    scale = Math.min(1.15, (w * .8572) / 1000, Math.max(.2, (tall - 48) / 562.5));
    const hold = $("hold").style;
    hold.width = `${1000 * scale}px`;
    hold.height = `${562.5 * scale}px`;
    hold.left = `${Math.round((w - 1000 * scale) / 2)}px`;
    hold.top = `${Math.round((tall - 562.5 * scale) / 2)}px`;
    $("gd").style.transform = `scale(${scale})`;
    cutField(w, tall);
  }
  function drawRuler() {
    const at = (n) => 184 + n * 97.2;
    let marks = "";
    for (let n = 0; n < 6.5; n += .25) marks += n % 1 ? `<circle cx="${at(n)}" cy="8" r=".8" fill="#9aa0a6"/>` : n ? `<text x="${at(n)}" y="11" text-anchor="middle">${n}</text>` : "";
    $("rule").innerHTML = `<rect x="111.5" width="72.5" y="1" height="13" fill="#e3e7ed"/><rect x="184" width="632" y="1" height="13" fill="#fff"/><rect x="816" width="72.5" y="1" height="13" fill="#e3e7ed"/><g font-family="'Google Sans', Roboto, 'Instrument Sans', sans-serif" font-size="9" fill="#5f6368">${marks}</g><path d="M179.5 5h9l-4.5 6zM811.5 5h9l-4.5 6z" fill="#1a73e8"/>`;
  }

  void ask({ type: "tracely-welcome-here" }); // background.js opens this page by itself if this never comes
  drawRuler();
  fit();
  new ResizeObserver(fit).observe($("panel"));
  // Signed in already (a reload, or an account this Chrome kept): not asked again.
  // Read from this Chrome, never asked of the worker: its answer waits for the
  // server, and the page stood empty until it came (owner, 2026-12-25: "it
  // glitches for a bit for some reason and then loads").
  async function signedInHere() {
    try { return Boolean((await chrome.storage.local.get({ authToken: "" })).authToken); } catch { return false; }
  }
  (async () => {
    const [known] = await Promise.all([signedInHere(), ...['400 31px "Libre B Plassery"', '400 13px "Instrument Sans"'].map((f) => document.fonts.load(f).catch(() => {}))]);
    if (me.step === "signin" && known) keep({ signedIn: true, step: "name" });
    go(me.step, true);
    void sheets.offsetWidth; // the paper is laid out where it goes before anything may slide
    document.body.classList.remove("opening");
    wakeField();
  })();
})();
