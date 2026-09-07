export interface NavigationItem {
  id: string;
  label: string;
  icon: string;
  route: string;
  placement?: "main" | "bottom";
  order: number;
}

export interface AppRoute {
  path: string;
  title: string;
  render: () => string;
}

export interface AppModule {
  id: string;
  name: string;
  enabled: boolean;
  routes: AppRoute[];
  navigation?: NavigationItem[];
}
