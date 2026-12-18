import { useEffect, useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import type { AuthUserProfile } from './components/layout/AuthModal';
import { loadActiveUser } from './components/layout/Navbar';
import { SourcesAndOpsModal } from './components/layout/SourcesAndOpsModal';
import { useConversations } from './hooks/useConversations';
import { HomePage } from './pages/HomePage';
import type { LanguagePreference } from './types/conversation';

function isAdminRouteRequested(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return (
    params.get('admin') === '1' ||
    window.location.hash.toLowerCase().includes('admin')
  );
}

export function App() {
  const [selectedLanguage, setSelectedLanguage] = useState<LanguagePreference>('AUTO');
  const [requestedDate, setRequestedDate] = useState<string | null>(null);
  const [adminOpen, setAdminOpen] = useState<boolean>(isAdminRouteRequested);
  const [currentUser, setCurrentUser] = useState<AuthUserProfile | null>(
    loadActiveUser,
  );

  useEffect(() => {
    const onHashOrPop = () => {
      if (isAdminRouteRequested()) {
        setAdminOpen(true);
      }
    };
    window.addEventListener('hashchange', onHashOrPop);
    window.addEventListener('popstate', onHashOrPop);
    return () => {
      window.removeEventListener('hashchange', onHashOrPop);
      window.removeEventListener('popstate', onHashOrPop);
    };
  }, []);

  const {
    conversations,
    activeConversation,
    activeConversationId,
    samplesHidden,
    isGenerating,
    submitQuestion,
    retryMessage,
    setMessageFeedback,
    selectConversation,
    startNewChat,
    clearSamples,
    restoreSamples,
    renameConversation,
    deleteConversation,
    togglePinConversation,
    toggleArchiveConversation,
  } = useConversations(
    selectedLanguage,
    requestedDate,
    currentUser?.email ?? 'guest',
  );

  return (
    <>
      <AppShell
        conversations={conversations}
        activeConversationId={activeConversationId}
        samplesHidden={samplesHidden}
        selectedLanguage={selectedLanguage}
        requestedDate={requestedDate}
        currentUser={currentUser}
        onUserChange={setCurrentUser}
        onSelectLanguage={setSelectedLanguage}
        onSelectRequestedDate={setRequestedDate}
        onSelectConversation={selectConversation}
        onNewChat={startNewChat}
        onClearSamples={clearSamples}
        onRestoreSamples={restoreSamples}
        onRenameConversation={renameConversation}
        onDeleteConversation={deleteConversation}
        onTogglePinConversation={togglePinConversation}
        onToggleArchiveConversation={toggleArchiveConversation}
      >
        <HomePage
          activeConversation={activeConversation}
          isGenerating={isGenerating}
          selectedLanguage={selectedLanguage}
          onSubmitQuery={submitQuestion}
          onRetryMessage={retryMessage}
          onFeedback={setMessageFeedback}
        />
      </AppShell>

      <SourcesAndOpsModal
        open={adminOpen}
        onClose={() => {
          setAdminOpen(false);
          if (window.location.hash.toLowerCase().includes('admin')) {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
          }
        }}
      />
    </>
  );
}

export default App;
