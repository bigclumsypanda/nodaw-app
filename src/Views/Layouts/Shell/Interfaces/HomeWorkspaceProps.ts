import type { AgentLibraryServices } from "@/Application/AgentLibrary/Interfaces/AgentLibraryServices";
import type { AppView } from "@/Views/Models/App/Types/AppView";
import type { HomePageProps } from "@/Views/Models/Home/Interfaces/HomePageProps";

import type { AppGlobalPageProps } from "./AppGlobalPageProps";

export interface HomeWorkspaceProps extends Omit<HomePageProps, "overview" | "onNavigate">, Omit<AppGlobalPageProps, "view">
{
  readonly agentLibrary: AgentLibraryServices;
  readonly view: AppView;
  readonly onNavigate: (view: AppView) => void;
}
