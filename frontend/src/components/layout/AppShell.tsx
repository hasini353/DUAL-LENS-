import { useState, type ReactNode } from 'react';
import type { Conversation, LanguagePreference } from '../../types/conversation';
import type { AuthUserProfile } from './AuthModal';
import { Navbar } from './Navbar';
import { Sidebar } from './Sidebar';

export interface AppShellProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  samplesHidden: boolean;
  selectedLanguage: LanguagePreference;
  requestedDate: string | null;
  currentUser: AuthUserProfile | null;
  onUserChange: (user: AuthUserProfile | null) => void;
  onSelectLanguage: (lang: LanguagePreference) => void;
  onSelectRequestedDate: (date: string | null) => void;
  onSelectConversation: (conversationId: string) => void;
  onNewChat: () => void;
  onClearSamples: () => void;
  onRestoreSamples: () => void;
  onRenameConversation: (conversationId: string, newTitle: string) => void;
  onDeleteConversation: (conversationId: string) => void;
  onTogglePinConversation: (conversationId: string) => void;
  onToggleArchiveConversation: (conversationId: string) => void;
  children: ReactNode;
}

export function AppShell({
  conversations,
  activeConversationId,
  samplesHidden,
  selectedLanguage,
  requestedDate,
  currentUser,
  onUserChange,
  onSelectLanguage,
  onSelectRequestedDate,
  onSelectConversation,
  onNewChat,
  onClearSamples,
  onRestoreSamples,
  onRenameConversation,
  onDeleteConversation,
  onTogglePinConversation,
  onToggleArchiveConversation,
  children,
}: AppShellProps) {
  const [desktopCollapsed, setDesktopCollapsed] = useState<boolean>(false);
  const [mobileOpen, setMobileOpen] = useState<boolean>(false);

  return (
    <div className="app-shell">
      <Sidebar
        conversations={conversations}
        activeConversationId={activeConversationId}
        samplesHidden={samplesHidden}
        desktopCollapsed={desktopCollapsed}
        mobileOpen={mobileOpen}
        onToggleDesktop={() => setDesktopCollapsed((prev) => !prev)}
        onCloseMobile={() => setMobileOpen(false)}
        onSelectConversation={onSelectConversation}
        onNewChat={onNewChat}
        onClearSamples={onClearSamples}
        onRestoreSamples={onRestoreSamples}
        onRenameConversation={onRenameConversation}
        onDeleteConversation={onDeleteConversation}
        onTogglePinConversation={onTogglePinConversation}
        onToggleArchiveConversation={onToggleArchiveConversation}
      />

      <div className="app-shell__workspace">
        <div className="app-shell__inner">
          <div className="app-shell__top">
            <Navbar
              selectedLanguage={selectedLanguage}
              requestedDate={requestedDate}
              currentUser={currentUser}
              onUserChange={onUserChange}
              onSelectLanguage={onSelectLanguage}
              onSelectRequestedDate={onSelectRequestedDate}
              onOpenMobileSidebar={() => setMobileOpen(true)}
            />
          </div>

          <main className="app-shell__main" aria-label="AU Compass workspace">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
