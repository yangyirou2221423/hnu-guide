const STORAGE_KEY = "freshman-bot-knowledge-v1";
const CHAT_KEY = "freshman-bot-chat-v1";

const sampleKnowledge = [
  {
    id: createId(),
    title: "报到材料",
    category: "入学报到",
    content:
      "新生报到通常需要携带录取通知书、身份证、近期证件照、个人档案、党团组织关系材料，以及学校要求的其他纸质材料。具体清单应以学校当年通知为准。",
    createdAt: Date.now(),
  },
  {
    id: createId(),
    title: "宿舍用品",
    category: "校园生活",
    content:
      "宿舍常用物品包括床上用品、洗漱用品、拖鞋、衣架、台灯、插排、常用药品和收纳用品。大件物品可到校后按宿舍规格再购买。",
    createdAt: Date.now() - 1000,
  },
  {
    id: createId(),
    title: "校园卡",
    category: "校园服务",
    content:
      "校园卡一般用于食堂消费、宿舍门禁、图书馆借阅和校内身份认证。领取和激活方式以迎新系统或辅导员通知为准。",
    createdAt: Date.now() - 2000,
  },
  {
    id: createId(),
    title: "联系辅导员",
    category: "咨询渠道",
    content:
      "遇到专业报到、班级安排、请假、资助、宿舍协调等问题，可以优先联系辅导员或学院迎新工作人员。紧急情况应联系学校公布的值班电话。",
    createdAt: Date.now() - 3000,
  },
];

const stopWords = new Set([
  "我",
  "想",
  "请问",
  "需要",
  "怎么",
  "什么",
  "哪些",
  "可以",
  "是否",
  "一下",
  "一个",
  "这个",
  "那个",
  "的",
  "了",
  "吗",
  "呢",
  "呀",
]);

const elements = {
  chatFeed: document.querySelector("#chatFeed"),
  questionForm: document.querySelector("#questionForm"),
  questionInput: document.querySelector("#questionInput"),
  knowledgeForm: document.querySelector("#knowledgeForm"),
  knowledgeTitle: document.querySelector("#knowledgeTitle"),
  knowledgeCategory: document.querySelector("#knowledgeCategory"),
  knowledgeContent: document.querySelector("#knowledgeContent"),
  saveKnowledgeButton: document.querySelector("#knowledgeForm button[type='submit']"),
  knowledgeCount: document.querySelector("#knowledgeCount"),
  knowledgeList: document.querySelector("#knowledgeList"),
  botStatus: document.querySelector("#botStatus"),
  clearChat: document.querySelector("#clearChat"),
  voiceToggle: document.querySelector("#voiceToggle"),
  exportKnowledge: document.querySelector("#exportKnowledge"),
  importKnowledge: document.querySelector("#importKnowledge"),
  resetKnowledge: document.querySelector("#resetKnowledge"),
  bulkText: document.querySelector("#bulkText"),
  learnBulk: document.querySelector("#learnBulk"),
  messageTemplate: document.querySelector("#messageTemplate"),
};

let knowledge = loadKnowledge();
let chat = loadChat();
let voiceEnabled = false;
let editingId = null;

renderKnowledge();
renderChat();

if (!chat.length) {
  addMessage(
    "bot",
    "新生助手",
    "你好，我可以根据右侧资料库回答新生问题。你也可以把学校通知、报到指南或常见问答粘贴进资料库让我学习。"
  );
}

elements.questionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const question = elements.questionInput.value.trim();
  if (!question) return;
  elements.questionInput.value = "";
  addMessage("user", "你", question);
  setStatus("正在检索资料");

  window.setTimeout(() => {
    const answer = answerQuestion(question, knowledge);
    addBotAnswer(answer);
    setStatus("已准备好回答");
  }, 240);
});

elements.knowledgeForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const draft = {
    id: editingId || createId(),
    title: elements.knowledgeTitle.value.trim(),
    category: elements.knowledgeCategory.value.trim(),
    content: elements.knowledgeContent.value.trim(),
    createdAt: Date.now(),
  };

  if (!draft.title || !draft.category || !draft.content) return;

  if (editingId) {
    knowledge = knowledge.map((entry) =>
      entry.id === editingId ? { ...entry, ...draft, updatedAt: Date.now() } : entry
    );
  } else {
    knowledge.unshift(draft);
  }

  saveKnowledge();
  renderKnowledge();
  elements.knowledgeForm.reset();
  elements.saveKnowledgeButton.textContent = "保存资料";
  addMessage("system", "资料库", editingId ? `已更新：${draft.title}` : `已学习：${draft.title}`);
  editingId = null;
});

elements.learnBulk.addEventListener("click", () => {
  const blocks = elements.bulkText.value
    .split(/\n\s*\n/g)
    .map((block) => block.trim())
    .filter(Boolean);

  if (!blocks.length) return;

  const now = Date.now();
  const entries = blocks.map((content, index) => ({
    id: createId(),
    title: makeTitle(content, index + 1),
    category: "批量资料",
    content,
    createdAt: now - index,
  }));

  knowledge = [...entries, ...knowledge];
  saveKnowledge();
  renderKnowledge();
  elements.bulkText.value = "";
  addMessage("system", "资料库", `已批量学习 ${entries.length} 条资料`);
});

elements.clearChat.addEventListener("click", () => {
  chat = [];
  saveChat();
  renderChat();
  addMessage("bot", "新生助手", "对话已清空。你可以继续提问，我会从资料库里找答案。");
});

elements.voiceToggle.addEventListener("click", () => {
  voiceEnabled = !voiceEnabled;
  elements.voiceToggle.classList.toggle("active", voiceEnabled);
  elements.voiceToggle.setAttribute("aria-pressed", String(voiceEnabled));
  setStatus(voiceEnabled ? "语音播报已开启" : "已准备好回答");
});

elements.exportKnowledge.addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(knowledge, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "freshman-knowledge.json";
  anchor.click();
  URL.revokeObjectURL(url);
});

elements.importKnowledge.addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    const text = await file.text();
    const imported = JSON.parse(text);
    const normalized = normalizeImportedKnowledge(imported);
    if (!normalized.length) throw new Error("empty");
    knowledge = [...normalized, ...knowledge];
    saveKnowledge();
    renderKnowledge();
    addMessage("system", "资料库", `已导入 ${normalized.length} 条资料`);
  } catch {
    addMessage("system", "资料库", "导入失败，请检查 JSON 文件内容。");
  } finally {
    event.target.value = "";
  }
});

elements.resetKnowledge.addEventListener("click", () => {
  knowledge = sampleKnowledge.map((entry) => ({ ...entry, id: createId(), createdAt: Date.now() }));
  saveKnowledge();
  renderKnowledge();
  addMessage("system", "资料库", "已恢复示例资料");
});

function loadKnowledge() {
  const preloaded = normalizeImportedKnowledge(window.PRELOADED_KNOWLEDGE || []);
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) return mergeKnowledge(preloaded, sampleKnowledge);

  try {
    const parsed = JSON.parse(stored);
    const normalized = normalizeImportedKnowledge(parsed);
    return mergeKnowledge(preloaded, normalized.length ? normalized : sampleKnowledge);
  } catch {
    return mergeKnowledge(preloaded, sampleKnowledge);
  }
}

function loadChat() {
  const stored = localStorage.getItem(CHAT_KEY);
  if (!stored) return [];

  try {
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.slice(-80) : [];
  } catch {
    return [];
  }
}

function saveKnowledge() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(knowledge));
}

function saveChat() {
  localStorage.setItem(CHAT_KEY, JSON.stringify(chat.slice(-80)));
}

function renderChat() {
  elements.chatFeed.innerHTML = "";
  chat.forEach((message) => renderMessage(message));
  elements.chatFeed.scrollTop = elements.chatFeed.scrollHeight;
}

function addMessage(role, name, body, sources = []) {
  const message = {
    id: createId(),
    role,
    name,
    body,
    sources,
    createdAt: Date.now(),
  };
  chat.push(message);
  saveChat();
  renderMessage(message);
  elements.chatFeed.scrollTop = elements.chatFeed.scrollHeight;

  if (role === "bot" && voiceEnabled) speak(body);
}

function renderMessage(message) {
  const node = elements.messageTemplate.content.firstElementChild.cloneNode(true);
  node.classList.add(message.role);
  node.querySelector(".message-name").textContent = message.name;
  node.querySelector(".message-body").textContent = message.body;

  if (message.sources?.length) {
    const row = document.createElement("div");
    row.className = "source-row";
    message.sources.forEach((source) => {
      const chip = document.createElement("span");
      chip.className = "source-chip";
      chip.textContent = source;
      row.append(chip);
    });
    node.append(row);
  }

  elements.chatFeed.append(node);
}

function addBotAnswer(answer) {
  addMessage("bot", "新生助手", answer.text, answer.sources);
}

function answerQuestion(question, entries) {
  if (!entries.length) {
    return {
      text: "我还没有学到资料。请先在右侧资料库保存学校通知或常见问答。",
      sources: [],
    };
  }

  const ranked = entries
    .map((entry) => ({ entry, score: scoreEntry(question, entry) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  if (!ranked.length || ranked[0].score < 0.08) {
    return {
      text:
        "我暂时没有在资料库里找到可靠答案。你可以把相关通知或问答粘贴到右侧资料库，保存后我就能基于它回答。",
      sources: [],
    };
  }

  const primary = ranked[0].entry;
  const supporting = ranked.slice(1).map((item) => item.entry);
  const details = supporting.length
    ? `\n\n我还参考了：${supporting.map((entry) => entry.title).join("、")}。`
    : "";

  return {
    text: `${primary.content}${details}`,
    sources: ranked.map((item) => item.entry.title),
  };
}

function scoreEntry(question, entry) {
  const questionTokens = tokenize(question);
  const text = `${entry.title} ${entry.category} ${entry.content}`;
  const entryTokens = tokenize(text);
  const entrySet = new Set(entryTokens);
  let hits = 0;
  let weightedHits = 0;

  questionTokens.forEach((token) => {
    if (entrySet.has(token)) {
      hits += 1;
      weightedHits += token.length >= 2 ? 1.4 : 0.8;
    }
  });

  const exactBoost = text.includes(question) ? 3 : 0;
  const titleBoost = [...questionTokens].some((token) => entry.title.includes(token)) ? 1.2 : 0;
  const density = weightedHits / Math.max(questionTokens.length, 1);
  const coverage = hits / Math.max(new Set(questionTokens).size, 1);

  return density * 0.7 + coverage * 0.3 + exactBoost + titleBoost;
}

function tokenize(text) {
  const clean = text
    .toLowerCase()
    .replace(/[^\p{Script=Han}a-z0-9]+/gu, " ")
    .trim();
  const words = clean
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word && !stopWords.has(word));
  const chinese = clean.replace(/[^\p{Script=Han}]/gu, "");
  const grams = [];

  for (let size = 2; size <= 4; size += 1) {
    for (let index = 0; index <= chinese.length - size; index += 1) {
      grams.push(chinese.slice(index, index + size));
    }
  }

  return [...words, ...grams].filter((token) => token.length > 1 && !stopWords.has(token));
}

function renderKnowledge() {
  elements.knowledgeCount.textContent = String(knowledge.length);
  elements.knowledgeList.innerHTML = "";

  knowledge.forEach((entry) => {
    const item = document.createElement("article");
    item.className = "knowledge-item";

    const title = document.createElement("h3");
    title.textContent = entry.title;

    const meta = document.createElement("span");
    meta.className = "item-meta";
    meta.textContent = entry.category;

    const content = document.createElement("p");
    content.textContent = entry.content.length > 120 ? `${entry.content.slice(0, 120)}...` : entry.content;

    const actions = document.createElement("div");
    actions.className = "item-actions";

    const useButton = document.createElement("button");
    useButton.type = "button";
    useButton.textContent = "编辑";
    useButton.addEventListener("click", () => {
      elements.knowledgeTitle.value = entry.title;
      elements.knowledgeCategory.value = entry.category;
      elements.knowledgeContent.value = entry.content;
      editingId = entry.id;
      elements.saveKnowledgeButton.textContent = "更新资料";
      elements.knowledgeTitle.focus();
    });

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "delete";
    deleteButton.textContent = "删除";
    deleteButton.addEventListener("click", () => removeKnowledge(entry.id));

    actions.append(useButton, deleteButton);
    item.append(title, meta, content, actions);
    elements.knowledgeList.append(item);
  });
}

function removeKnowledge(id) {
  knowledge = knowledge.filter((entry) => entry.id !== id);
  if (editingId === id) {
    editingId = null;
    elements.knowledgeForm.reset();
    elements.saveKnowledgeButton.textContent = "保存资料";
  }
  saveKnowledge();
  renderKnowledge();
}

function normalizeImportedKnowledge(input) {
  const rawItems = Array.isArray(input) ? input : input?.knowledge;
  if (!Array.isArray(rawItems)) return [];

  return rawItems
    .map((item) => ({
      id: typeof item.id === "string" ? item.id : createId(),
      title: String(item.title || "未命名资料").trim(),
      category: String(item.category || "导入资料").trim(),
      content: String(item.content || item.body || "").trim(),
      createdAt: Number(item.createdAt) || Date.now(),
    }))
    .filter((item) => item.content);
}

function mergeKnowledge(...groups) {
  const merged = [];
  const seen = new Set();

  groups.flat().forEach((item) => {
    if (!item?.content) return;
    const key = `${item.title}|${item.category}|${item.content}`;
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(item);
  });

  localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  return merged;
}

function makeTitle(content, index) {
  const firstLine = content.split(/\n/).find(Boolean) || "";
  const compact = firstLine.replace(/[，。！？、,.!?]/g, " ").trim();
  return compact.slice(0, 18) || `批量资料 ${index}`;
}

function setStatus(text) {
  elements.botStatus.textContent = text;
}

function createId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function speak(text) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text.replace(/\n+/g, " "));
  utterance.lang = "zh-CN";
  utterance.rate = 1;
  window.speechSynthesis.speak(utterance);
}
