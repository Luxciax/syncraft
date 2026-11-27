import { createIcons, icons } from "lucide";
import { createApplication } from "./app/application";
import { initializePersistentState } from "./services/storage/native-state";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";

const root = document.querySelector<HTMLElement>("#app");

if (!root) {
  throw new Error("Syncraft root element was not found.");
}

const refreshIcons = () => createIcons({ icons });

async function bootstrap(): Promise<void> {
  await initializePersistentState();
  createApplication(root!, refreshIcons);
  refreshIcons();
}

void bootstrap().catch(() => {
  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.textContent = "应用启动失败，请检查本地数据或运行环境后重试。";
  const retry = document.createElement("button");
  retry.textContent = "重新加载";
  retry.addEventListener("click", () => window.location.reload());
  root!.replaceChildren(message, retry);
});
