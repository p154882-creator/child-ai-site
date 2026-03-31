const state = {
  conversation: [],
  isRecording: false,
  isStarted: false,
  partialTranscript: "",
  lastAssistantReply: "",
  speechRecognition: null,
  mediaRecorder: null,
  stream: null,
  audioChunks: [],
  hasSpeechRecognition: false
};

const startButton = document.getElementById("startButton");
const holdToTalkButton = document.getElementById("holdToTalkButton");
const conversationEl = document.getElementById("conversation");
const transcriptPreviewEl = document.getElementById("transcriptPreview");
const statusPillEl = document.getElementById("statusPill");
const statusNoteEl = document.getElementById("statusNote");
const replayButton = document.getElementById("replayButton");
const styleSelect = document.getElementById("styleSelect");
const childNameInput = document.getElementById("childNameInput");
const messageTemplate = document.getElementById("messageTemplate");

const initialPrompt =
  "你好呀，我是会听故事的小星星。今天你的心情像太阳、云朵，还是小雨点呢？你可以按住大按钮，慢慢告诉我。";

setup();

function setup() {
  prepareSpeechRecognition();
  bindEvents();
  appendMessage("assistant", "AI 小伙伴", initialPrompt);
  state.lastAssistantReply = initialPrompt;
  replayButton.disabled = false;
}

function bindEvents() {
  startButton.addEventListener("click", handleStart);
  replayButton.addEventListener("click", () => speakText(state.lastAssistantReply));

  const startRecording = (event) => {
    event.preventDefault();
    if (!state.isStarted || state.isRecording) {
      return;
    }

    beginRecording();
  };

  const stopRecording = async (event) => {
    event.preventDefault();
    if (!state.isRecording) {
      return;
    }

    await endRecording();
  };

  holdToTalkButton.addEventListener("pointerdown", startRecording);
  holdToTalkButton.addEventListener("pointerup", stopRecording);
  holdToTalkButton.addEventListener("pointercancel", stopRecording);
  holdToTalkButton.addEventListener("pointerleave", (event) => {
    if (state.isRecording && event.pointerType !== "mouse") {
      stopRecording(event);
    }
  });
}

async function handleStart() {
  if (state.isStarted) {
    speakText(state.lastAssistantReply);
    return;
  }

  try {
    state.stream = await navigator.mediaDevices.getUserMedia({ audio: true });

    if (window.MediaRecorder) {
      state.mediaRecorder = new MediaRecorder(state.stream);
      state.mediaRecorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) {
          state.audioChunks.push(event.data);
        }
      });
    }

    state.isStarted = true;
    holdToTalkButton.disabled = false;
    startButton.textContent = "已开始，继续聊天";
    updateStatus("可以说话啦", "AI 会先读问题，你按住大按钮回答，松开后自动发送。");
    speakText(state.lastAssistantReply);
  } catch (error) {
    updateStatus("麦克风未开启", "请允许浏览器使用麦克风，然后再点一次开始。");
  }
}

function prepareSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!SpeechRecognition) {
    state.hasSpeechRecognition = false;
    updateStatus(
      "可录音，识别受限",
      "当前浏览器不支持内置语音识别。原型仍可录音，但自动转文字建议在安卓 Chrome 中测试。"
    );
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = "zh-CN";
  recognition.interimResults = true;
  recognition.continuous = true;

  recognition.onresult = (event) => {
    const transcript = Array.from(event.results)
      .map((result) => result[0].transcript)
      .join("")
      .trim();

    state.partialTranscript = transcript;
    transcriptPreviewEl.textContent = transcript || "我在认真听，你慢慢说。";
  };

  recognition.onerror = () => {
    transcriptPreviewEl.textContent = "这次没有清楚听到，可以再按住说一次。";
  };

  state.speechRecognition = recognition;
  state.hasSpeechRecognition = true;
}

function beginRecording() {
  state.isRecording = true;
  state.partialTranscript = "";
  state.audioChunks = [];
  holdToTalkButton.classList.add("is-recording");
  holdToTalkButton.querySelector(".talk-label").textContent = "正在听";
  transcriptPreviewEl.textContent = "我在认真听，你慢慢说。";
  updateStatus("正在录音", "松开按钮后会自动发送给 AI。");

  if (state.mediaRecorder && state.mediaRecorder.state === "inactive") {
    state.mediaRecorder.start();
  }

  if (state.speechRecognition) {
    try {
      state.speechRecognition.start();
    } catch (error) {
      // Some browsers throw if start is called too quickly in sequence.
    }
  }
}

async function endRecording() {
  state.isRecording = false;
  holdToTalkButton.classList.remove("is-recording");
  holdToTalkButton.querySelector(".talk-label").textContent = "按住说话";
  updateStatus("正在整理", "我在把刚才的话交给 AI 小伙伴。");

  if (state.speechRecognition) {
    try {
      state.speechRecognition.stop();
    } catch (error) {
      // Ignore unsupported stop states.
    }
  }

  if (state.mediaRecorder && state.mediaRecorder.state !== "inactive") {
    await new Promise((resolve) => {
      state.mediaRecorder.addEventListener("stop", resolve, { once: true });
      state.mediaRecorder.stop();
    });
  }

  const userText = state.partialTranscript.trim();
  transcriptPreviewEl.textContent = userText || "这次没有识别到清晰内容，可以再试一次。";

  if (!userText) {
    updateStatus("没有听清", "可以再按住按钮说一次，尽量靠近手机一点。");
    return;
  }

  appendMessage("user", childNameInput.value.trim() || "小朋友", userText);
  state.conversation.push({ role: "user", content: userText });

  try {
    const reply = await fetchAssistantReply();
    appendMessage("assistant", "AI 小伙伴", reply);
    state.conversation.push({ role: "assistant", content: reply });
    state.lastAssistantReply = reply;
    replayButton.disabled = false;
    updateStatus("轮到 AI 啦", "它已经想好下一句了，也会读给孩子听。");
    speakText(reply);
  } catch (error) {
    appendMessage(
      "assistant",
      "AI 小伙伴",
      "我刚刚有一点走神了。你可以再按住按钮说一次，我们继续聊。"
    );
    updateStatus("连接暂时中断", "请检查豆包配置或网络，然后再试一次。");
  }
}

async function fetchAssistantReply() {
  const response = await fetch("/api/chat", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      childName: childNameInput.value.trim() || "小朋友",
      sessionStyle: styleSelect.value,
      messages: state.conversation
    })
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Request failed");
  }

  return data.reply;
}

function appendMessage(role, label, text) {
  const fragment = messageTemplate.content.cloneNode(true);
  const article = fragment.querySelector(".message");
  article.dataset.role = role;
  fragment.querySelector(".message-role").textContent = label;
  fragment.querySelector(".message-text").textContent = text;
  conversationEl.appendChild(fragment);
  conversationEl.scrollTop = conversationEl.scrollHeight;
}

function updateStatus(title, note) {
  statusPillEl.textContent = title;
  statusNoteEl.textContent = note;
}

function speakText(text) {
  if (!("speechSynthesis" in window) || !text) {
    return;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "zh-CN";
  utterance.rate = styleSelect.value === "nursery" ? 0.92 : 0.98;
  utterance.pitch = 1.28;
  utterance.volume = 1;
  window.speechSynthesis.speak(utterance);
}
