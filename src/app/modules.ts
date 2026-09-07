import type { AppModule } from "./module-registry/types";
import { renderTasksPage } from "../modules/tasks/render";
import { renderRemotesPage } from "../modules/remotes/render";
import { renderHistoryPage } from "../modules/history/render";
import { renderSettingsPage } from "../modules/settings/render";

export const appModules: AppModule[] = [
  {
    id: "tasks",
    name: "任务",
    enabled: true,
    routes: [{ path: "/tasks", title: "任务", render: renderTasksPage }],
    navigation: [{ id: "tasks", label: "任务", icon: "layers-3", route: "/tasks", placement: "main", order: 10 }],
  },
  {
    id: "remotes",
    name: "存储",
    enabled: true,
    routes: [{ path: "/remotes", title: "存储", render: renderRemotesPage }],
    navigation: [{ id: "remotes", label: "存储", icon: "database", route: "/remotes", placement: "main", order: 20 }],
  },
  {
    id: "history",
    name: "历史",
    enabled: true,
    routes: [{ path: "/history", title: "历史", render: renderHistoryPage }],
    navigation: [{ id: "history", label: "历史", icon: "history", route: "/history", placement: "main", order: 30 }],
  },
  {
    id: "settings",
    name: "设置",
    enabled: true,
    routes: [{ path: "/settings", title: "设置", render: renderSettingsPage }],
    navigation: [{ id: "settings", label: "设置", icon: "settings-2", route: "/settings", placement: "bottom", order: 100 }],
  },
];
