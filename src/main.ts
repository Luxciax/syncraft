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

void bootstrap();
