import { useEffect, useMemo } from "react";

import { HomeServiceFactory } from "@/Application/Home/Models/HomeServiceFactory";
import { AppUpdateService } from "@/Application/Updates/Models/AppUpdateService";
import { OverlayScrollLock } from "@/Views/Components/App/OverlayScrollLock";
import { AppConfigLoader } from "@/Views/Config/AppConfig/Models/AppConfigLoader";
import { AppShell } from "@/Views/Layouts/AppShell";
import { type AppBootstrapProps } from "@/Views/Layouts/Bootstrap/Interfaces/AppBootstrapProps";
import { StartupGate } from "@/Views/Layouts/StartupGate";
import { ContentProvider } from "@/Views/Providers/Content/ContentProvider";
import { InterfaceScaleProvider } from "@/Views/Providers/InterfaceScale/interface-scale-provider";
import { NotificationsProvider } from "@/Views/Providers/Notifications/notifications-provider";
import { PersistenceProvider } from "@/Views/Providers/Persistence/persistence-provider";
import { PreferencesProvider } from "@/Views/Providers/Preferences/preferences-provider";
import { ThemeProvider } from "@/Views/Providers/Theme/theme-provider";
import { AppUpdatesProvider } from "@/Views/Providers/Updates/app-updates-provider";
import { WelcomeTourProvider } from "@/Views/Providers/WelcomeTour/WelcomeTourProvider";

export function AppBootstrap({
  env,
  bridge,
  persistence,
  preferences,
  piRuntime,
  mcpServices,
  initialThemeMode,
  initialInterfaceScale,
}: AppBootstrapProps)
{
  const config = AppConfigLoader.load(env);
  const updates = useMemo(() => new AppUpdateService({ port: bridge, preferences }), [bridge, preferences]);
  const homeService = useMemo(() => HomeServiceFactory.create(bridge, persistence), [bridge, persistence]);

  useEffect(() => {
    document.title = config.appName;
  }, [config.appName]);

  return (
    <PreferencesProvider preferences={preferences}>
      <OverlayScrollLock />
      <ThemeProvider preferences={preferences} initialMode={initialThemeMode}>
        <InterfaceScaleProvider bridge={bridge} preferences={preferences} initialScale={initialInterfaceScale}>
          <NotificationsProvider>
            <StartupGate bridge={bridge}>
              <PersistenceProvider persistence={persistence}>
                <AppUpdatesProvider service={updates}>
                  <ContentProvider bridge={bridge}>
                    <WelcomeTourProvider>
                      <AppShell
                        bridge={bridge}
                        homeService={homeService}
                        piRuntime={piRuntime}
                        mcpServices={mcpServices}
                      />
                    </WelcomeTourProvider>
                  </ContentProvider>
                </AppUpdatesProvider>
              </PersistenceProvider>
            </StartupGate>
          </NotificationsProvider>
        </InterfaceScaleProvider>
      </ThemeProvider>
    </PreferencesProvider>
  );
}
