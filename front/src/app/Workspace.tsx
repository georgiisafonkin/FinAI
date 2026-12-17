import { useLanguage } from "../shared/language";
import { ChatHeader } from "../features/chats/ChatHeader";
import { ChatList } from "../features/chats/ChatList";
import { ChatSidebar } from "../features/chats/ChatSidebar";
import { DocumentsPanel } from "../features/documents/DocumentsPanel";
import { Composer } from "../features/messages/Composer";
import { MessageThread } from "../features/messages/MessageThread";
import { WelcomeScreen } from "../features/messages/WelcomeScreen";
import { SourcesPanel } from "../features/sources/SourcesPanel";
import { SettingsMenu } from "../features/settings/SettingsMenu";
import { ConnectionBanner } from "./ConnectionBanner";
import { useWorkspace } from "./useWorkspace";

export function Workspace() {
  const { t, errorText } = useLanguage();
  const {
    navigation, connection, chatList, header, startNaming, thread, sources,
    sendError, composer, question, welcome, documents,
  } = useWorkspace();
  const { drawer, sidebar, showingSources, openDrawer, dismissDrawer } = navigation;

  return (
    <div
      className={
        "workspace" +
        (showingSources ? " expanded" : "") +
        (sidebar ? " browsing" : "")
      }
    >
      <button
        className="backdrop"
        tabIndex={-1}
        aria-label={t("Dismiss panel")}
        onClick={dismissDrawer}
      />
      <ChatSidebar
        inert={showingSources}
        closeButton={navigation.closeWorkspace}
        onClose={dismissDrawer}
        disabled={chatList.busy || connection.unavailable || header.naming}
        onNew={startNaming}
      >
        <DocumentsPanel {...documents} />
        <ChatList {...chatList} />
        <SettingsMenu {...navigation.settings} />
      </ChatSidebar>
      <main inert={!!drawer}>
        <ChatHeader
          {...header}
          showingSources={showingSources}
          onOpenLibrary={(trigger) => openDrawer("library", trigger)}
          onOpenSources={(trigger) => openDrawer("sources", trigger)}
        />
        {connection.unavailable && (
          <ConnectionBanner retrying={connection.retrying} reconnect={connection.reconnect} />
        )}
        <MessageThread {...thread}>
          <WelcomeScreen {...welcome} {...question} />
        </MessageThread>
        {sendError && (
          <p className="sendError" role="alert">
            {errorText(sendError)}
          </p>
        )}
        <Composer {...composer} {...question} />
      </main>
      <SourcesPanel
        {...sources}
        showingSources={showingSources}
        closeSources={navigation.closeSources}
        dismissDrawer={dismissDrawer}
      />
    </div>
  );
}
