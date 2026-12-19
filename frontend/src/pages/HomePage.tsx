import { ChatComposer } from '../components/chat/ChatComposer';
import { ConversationThread } from '../components/chat/ConversationThread';
import type {
  Conversation,
  LanguagePreference,
  MessageFeedback,
} from '../types/conversation';
import './HomePage.css';

export interface HomePageProps {
  activeConversation: Conversation | null;
  isGenerating: boolean;
  selectedLanguage: LanguagePreference;
  onSubmitQuery: (query: string, attachmentNames: string[]) => void;
  onRetryMessage: (conversationId: string, assistantMessageId: string) => void;
  onFeedback: (
    conversationId: string,
    messageId: string,
    value: Exclude<MessageFeedback, null>,
  ) => void;
}

export function HomePage({
  activeConversation,
  isGenerating,
  selectedLanguage,
  onSubmitQuery,
  onRetryMessage,
  onFeedback,
}: HomePageProps) {
  const hasConversation = activeConversation !== null;

  return (
    <>
      <div
        className={`app-shell__center${
          hasConversation ? ' app-shell__center--compact' : ''
        }`}
      >
        {activeConversation ? (
          <ConversationThread
            conversationId={activeConversation.id}
            messages={activeConversation.messages}
            isGenerating={isGenerating}
            onSelectFollowUp={(question) => onSubmitQuery(question, [])}
            onRetry={onRetryMessage}
            onFeedback={onFeedback}
          />
        ) : (
          <section className="agent-backdrop" aria-labelledby="welcome-heading">
            <div className="agent-backdrop__compass-stage" aria-hidden="true">
              <svg
                className="agent-backdrop__emblem"
                viewBox="0 0 160 160"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <circle
                  cx="80"
                  cy="80"
                  r="68"
                  stroke="#101F35"
                  strokeOpacity="0.14"
                  strokeWidth="1.5"
                />
                <circle
                  cx="80"
                  cy="80"
                  r="60"
                  stroke="#173F5F"
                  strokeOpacity="0.16"
                  strokeWidth="1"
                />

                <line
                  x1="80"
                  y1="10"
                  x2="80"
                  y2="20"
                  stroke="#F2B84B"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <line
                  x1="80"
                  y1="140"
                  x2="80"
                  y2="150"
                  stroke="#101F35"
                  strokeOpacity="0.3"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <line
                  x1="10"
                  y1="80"
                  x2="20"
                  y2="80"
                  stroke="#101F35"
                  strokeOpacity="0.3"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                <line
                  x1="140"
                  y1="80"
                  x2="150"
                  y2="80"
                  stroke="#101F35"
                  strokeOpacity="0.3"
                  strokeWidth="2"
                  strokeLinecap="round"
                />

                <line
                  x1="31"
                  y1="31"
                  x2="37"
                  y2="37"
                  stroke="#526174"
                  strokeOpacity="0.35"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <line
                  x1="129"
                  y1="31"
                  x2="123"
                  y2="37"
                  stroke="#526174"
                  strokeOpacity="0.35"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <line
                  x1="31"
                  y1="129"
                  x2="37"
                  y2="123"
                  stroke="#526174"
                  strokeOpacity="0.35"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <line
                  x1="129"
                  y1="129"
                  x2="123"
                  y2="123"
                  stroke="#526174"
                  strokeOpacity="0.35"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />

                <g className="compass-ring-orbit">
                  <circle
                    cx="80"
                    cy="80"
                    r="48"
                    stroke="#42BFCB"
                    strokeOpacity="0.55"
                    strokeWidth="1.5"
                    strokeDasharray="6 6"
                  />
                  <circle cx="80" cy="32" r="2.5" fill="#009D91" />
                </g>

                <g className="compass-needle-seek">
                  <polygon points="80,26 91,80 80,74" fill="#009D91" />
                  <polygon points="80,26 69,80 80,74" fill="#42BFCB" />

                  <polygon points="80,134 91,80 80,86" fill="#101F35" />
                  <polygon points="80,134 69,80 80,86" fill="#173F5F" />
                  <polygon points="80,134 83.5,118 76.5,118" fill="#F2B84B" />

                  <circle cx="80" cy="80" r="8" fill="#FFFFFF" />
                  <circle
                    cx="80"
                    cy="80"
                    r="8"
                    stroke="#101F35"
                    strokeOpacity="0.18"
                    strokeWidth="1.5"
                  />
                  <circle cx="80" cy="80" r="3.5" fill="#101F35" />
                </g>
              </svg>
            </div>

            <span className="agent-backdrop__badge">
              <span className="agent-backdrop__badge-dot" aria-hidden="true" />
              AU Small Finance Bank &middot; AI Discovery
            </span>

            <h1 id="welcome-heading" className="agent-backdrop__heading">
              AU Compass
            </h1>
            <p className="agent-backdrop__sublabel">
              Navigate AU Bank accounts, cards, loans &amp; official charges
              with clarity
            </p>
            <p
              className="agent-backdrop__sublabel"
              style={{ fontSize: '0.72rem', opacity: 0.78, marginTop: '-0.35rem' }}
            >
              AU Compass is an independent prototype and is not an official AU Bank service.
            </p>

            <div
              className="agent-backdrop__suggestions"
              aria-label="Guided banking discovery journeys"
            >
              {[
                'What documents are required to open an account?',
                'Where can I find the latest schedule of charges?',
                'AU bank me khata kaise khole?',
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="agent-backdrop__chip"
                  disabled={isGenerating}
                  onClick={() => onSubmitQuery(suggestion, [])}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      <div className="app-shell__bottom">
        <ChatComposer
          isGenerating={isGenerating}
          selectedLanguage={selectedLanguage}
          onSubmitQuery={onSubmitQuery}
        />
      </div>
    </>
  );
}
