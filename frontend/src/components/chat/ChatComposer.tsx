import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertTriangle,
  ArrowUp,
  FileText,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  X,
} from 'lucide-react';
import type { LanguagePreference } from '../../types/conversation';
import './ChatComposer.css';

interface SelectedFileItem {
  id: string;
  file: File;
}

type VoiceStatus =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'unsupported'
  | 'denied';

export interface ChatComposerProps {
  isGenerating: boolean;
  selectedLanguage?: LanguagePreference;
  onSubmitQuery: (query: string, attachmentNames: string[]) => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function normalizeVoiceTranscript(text: string): string {
  return text
    .replace(/\b(?:hey\s+you|ay\s+you|are\s+you|o\s*u|a\s*u|e\s*u)\s+bank\b/gi, 'AU Bank')
    .replace(/\b(?:k\s+y\s+c)\b/gi, 'KYC')
    .replace(/\b(?:v\s+k\s*y\s*c|we\s+kyc|video\s+k\s*y\s*c)\b/gi, 'vKYC')
    .replace(/\b(?:f\s+d|eff\s+dee)\b/gi, 'FD')
    .replace(/\b(?:a\s+m\s+b)\b/gi, 'AMB')
    .replace(/\b(?:a\s+q\s+b)\b/gi, 'AQB')
    .replace(/\b(?:m\s+i\s+t\s+c)\b/gi, 'MITC')
    .replace(/\b(?:n\s+e\s+f\s+t|naft)\b/gi, 'NEFT')
    .replace(/\b(?:r\s+t\s+g\s+s)\b/gi, 'RTGS')
    .replace(/\b(?:i\s+m\s+p\s+s)\b/gi, 'IMPS')
    .replace(/\b(?:zenith|zeenat|zenit)\s+plus\b/gi, 'Zenith+')
    .replace(/\b(?:l\s+i\s+t)\s+(?:card|kart)\b/gi, 'LIT card')
    .replace(/(.)\1{2,}/g, '$1$1')
    .replace(/\s+/g, ' ')
    .trim();
}

const BANKING_TERM_HINT_RE =
  /\b(au\s*bank|kyc|vkyc|fd|amb|aqb|mitc|neft|rtgs|imps|zenith|lit|savings|account|charges|balance)\b/i;

interface BrowserSpeechAlternative {
  transcript: string;
}

interface BrowserSpeechResult extends ArrayLike<BrowserSpeechAlternative> {
  isFinal?: boolean;
}

interface BrowserSpeechResultEvent {
  results: ArrayLike<BrowserSpeechResult>;
}

interface BrowserSpeechErrorEvent {
  error?: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: BrowserSpeechResultEvent) => void) | null;
  onerror: ((e: BrowserSpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

function pickBestAlternative(result: BrowserSpeechResult): string {
  if (!result || result.length === 0) return '';
  for (let i = 0; i < result.length; i += 1) {
    const candidate = result[i]?.transcript?.trim() ?? '';
    if (candidate && BANKING_TERM_HINT_RE.test(candidate)) {
      return candidate;
    }
  }
  return result[0]?.transcript?.trim() ?? '';
}

function extractSessionTranscript(results: ArrayLike<BrowserSpeechResult>): {
  finalText: string;
  interimText: string;
} {
  const finalParts: string[] = [];
  const interimParts: string[] = [];

  for (let i = 0; i < results.length; i += 1) {
    const res = results[i];
    const phrase = pickBestAlternative(res);
    if (!phrase) continue;

    if (res.isFinal) {
      const prev = finalParts[finalParts.length - 1];
      if (!prev || prev.toLowerCase() !== phrase.toLowerCase()) {
        finalParts.push(phrase);
      }
    } else {
      interimParts.push(phrase);
    }
  }

  return {
    finalText: normalizeVoiceTranscript(finalParts.join(' ')),
    interimText: normalizeVoiceTranscript(interimParts.join(' ')),
  };
}

export function ChatComposer({
  isGenerating,
  selectedLanguage = 'AUTO',
  onSubmitQuery,
}: ChatComposerProps) {
  const [query, setQuery] = useState<string>('');
  const [attachments, setAttachments] = useState<SelectedFileItem[]>([]);
  const [validationNotice, setValidationNotice] = useState<string | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('idle');
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const voiceBaseQueryRef = useRef<string>('');
  const lastFinalVoiceRef = useRef<string>('');
  const lastCombinedVoiceRef = useRef<string>('');

  const isEmpty = query.trim().length === 0;
  const canSubmit = !isEmpty && !isGenerating;

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }
    textarea.style.height = 'auto';
    const nextHeight = Math.min(Math.max(textarea.scrollHeight, 52), 180);
    textarea.style.height = `${nextHeight}px`;
  }, [query]);

  useEffect(() => {
    if (voiceStatus !== 'recording') {
      setRecordingSeconds(0);
      return;
    }

    const intervalId = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [voiceStatus]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort?.();
          recognitionRef.current.stop();
        } catch {
          // Ignore unmount cleanup errors
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const stopVoiceRecognition = () => {
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // Ignore stop errors if recognition already ended
      }
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) {
      return;
    }

    const nextItems: SelectedFileItem[] = Array.from(files).map(
      (file, index) => ({
        id: `${file.name}-${file.lastModified}-${index}`,
        file,
      }),
    );

    setAttachments((prev) => [...prev, ...nextItems]);
    event.target.value = '';
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const handleVoiceToggle = () => {
    if (isGenerating) {
      return;
    }

    if (voiceStatus === 'recording' || voiceStatus === 'requesting') {
      stopVoiceRecognition();
      const committed =
        lastFinalVoiceRef.current || lastCombinedVoiceRef.current;
      if (committed) {
        setQuery(
          [voiceBaseQueryRef.current, committed].filter(Boolean).join(' '),
        );
      }
      setVoiceStatus('idle');
      return;
    }

    const speechWindow = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechCtor =
      speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;

    if (!SpeechCtor) {
      setVoiceStatus('unsupported');
      return;
    }

    setValidationNotice(null);
    voiceBaseQueryRef.current = query.trim();
    lastFinalVoiceRef.current = '';
    lastCombinedVoiceRef.current = '';

    try {
      const recognition = new SpeechCtor();
      recognition.lang = selectedLanguage === 'HI' ? 'hi-IN' : 'en-IN';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 3;

      recognition.onresult = (event) => {
        const { finalText, interimText } = extractSessionTranscript(
          event.results,
        );
        lastFinalVoiceRef.current = finalText;
        const spoken = [finalText, interimText].filter(Boolean).join(' ');
        lastCombinedVoiceRef.current = spoken;

        // Idempotently rebuild full input from base + current session results (never appends duplicates)
        const nextQuery = [voiceBaseQueryRef.current, spoken]
          .filter(Boolean)
          .join(' ');
        setQuery(nextQuery);
      };

      recognition.onerror = (event) => {
        const code = event?.error ?? '';
        stopVoiceRecognition();
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceStatus('denied');
        } else if (code === 'audio-capture' || code === 'network') {
          setVoiceStatus('idle');
          setValidationNotice(
            'Voice recognition could not connect or capture audio. Please try again or type your question.',
          );
        } else {
          setVoiceStatus('idle');
        }
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        const committed =
          lastFinalVoiceRef.current || lastCombinedVoiceRef.current;
        if (committed) {
          setQuery(
            [voiceBaseQueryRef.current, committed].filter(Boolean).join(' '),
          );
        }
        setVoiceStatus('idle');
      };

      recognitionRef.current = recognition;
      setVoiceStatus('recording');
      recognition.start();
    } catch {
      stopVoiceRecognition();
      setVoiceStatus('denied');
    }
  };

  const handleSubmit = () => {
    if (isGenerating) {
      return;
    }

    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      setValidationNotice('Please enter a question before sending.');
      return;
    }

    if (voiceStatus === 'recording' || voiceStatus === 'requesting') {
      stopVoiceRecognition();
      setVoiceStatus('idle');
    }

    const fileNames = attachments.map((item) => item.file.name);
    setValidationNotice(null);
    setQuery('');
    setAttachments([]);
    onSubmitQuery(trimmedQuery, fileNames);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      handleSubmit();
    }
  };

  return (
    <section
      className={`chat-composer${isGenerating ? ' chat-composer--disabled' : ''}`}
      aria-label="AU Compass conversational composer"
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg"
        className="chat-composer__file-input"
        aria-label="Select files to attach"
        onChange={handleFileChange}
        disabled={isGenerating}
      />

      {attachments.length > 0 ? (
        <div
          className="chat-composer__attachments"
          aria-label="Selected attachments"
        >
          {attachments.map((item) => (
            <div key={item.id} className="chat-composer__file-chip">
              <FileText
                size={13}
                strokeWidth={2}
                className="chat-composer__file-icon"
                aria-hidden="true"
              />
              <span className="chat-composer__file-name" title={item.file.name}>
                {item.file.name}
              </span>
              <span className="chat-composer__file-size">
                {formatFileSize(item.file.size)}
              </span>
              <button
                type="button"
                className="chat-composer__file-remove"
                aria-label={`Remove ${item.file.name}`}
                title={`Remove ${item.file.name}`}
                disabled={isGenerating}
                onClick={() => handleRemoveAttachment(item.id)}
              >
                <X size={13} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {validationNotice ? (
        <div
          className="chat-composer__banner chat-composer__banner--warning"
          role="status"
          aria-live="polite"
        >
          <span className="chat-composer__banner-info">
            <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
            <span>{validationNotice}</span>
          </span>
          <button
            type="button"
            className="chat-composer__banner-action"
            onClick={() => setValidationNotice(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {voiceStatus === 'requesting' ? (
        <div
          className="chat-composer__banner chat-composer__banner--recording"
          role="status"
          aria-live="polite"
        >
          <span className="chat-composer__banner-info">
            <Loader2
              size={14}
              strokeWidth={2}
              className="chat-composer__spinner"
              aria-hidden="true"
            />
            <span>Requesting microphone permission...</span>
          </span>
          <button
            type="button"
            className="chat-composer__banner-action"
            onClick={() => {
              stopVoiceRecognition();
              setVoiceStatus('idle');
            }}
          >
            Cancel
          </button>
        </div>
      ) : null}

      {voiceStatus === 'recording' ? (
        <div
          className="chat-composer__banner chat-composer__banner--recording"
          role="status"
          aria-live="polite"
        >
          <span className="chat-composer__banner-info">
            <span className="chat-composer__rec-dot" aria-hidden="true" />
            <span>
              Listening ({formatElapsed(recordingSeconds)}) &mdash; speak in
              English, Hindi, or Hinglish
            </span>
          </span>
          <button
            type="button"
            className="chat-composer__banner-action"
            onClick={() => {
              stopVoiceRecognition();
              setVoiceStatus('idle');
            }}
          >
            Stop
          </button>
        </div>
      ) : null}

      {voiceStatus === 'unsupported' || voiceStatus === 'denied' ? (
        <div
          className="chat-composer__banner chat-composer__banner--warning"
          role="status"
          aria-live="polite"
        >
          <span className="chat-composer__banner-info">
            <AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
            <span>
              {voiceStatus === 'unsupported'
                ? 'Voice recording is unavailable in this browser. Please type your question.'
                : 'Microphone access was denied or unavailable. Please type your question.'}
            </span>
          </span>
          <button
            type="button"
            className="chat-composer__banner-action"
            aria-label="Dismiss voice notice"
            onClick={() => setVoiceStatus('idle')}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <label htmlFor="au-compass-composer-input" className="sr-only">
        Ask AU Compass about banking products, services, charges and more
      </label>

      <textarea
        ref={textareaRef}
        id="au-compass-composer-input"
        className="chat-composer__textarea"
        rows={2}
        placeholder="Ask AU Compass about banking products, services, charges and more..."
        value={query}
        disabled={isGenerating}
        onChange={(event) => {
          setQuery(event.target.value);
          if (validationNotice && event.target.value.trim().length > 0) {
            setValidationNotice(null);
          }
        }}
        onKeyDown={handleKeyDown}
      />

      <div className="chat-composer__toolbar">
        <div className="chat-composer__group">
          <button
            type="button"
            className="chat-composer__action"
            aria-label="Attach document"
            title="Attach preview (public info chat does not read private files)"
            disabled={isGenerating}
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip size={16} strokeWidth={1.9} aria-hidden="true" />
            <span>Attach</span>
          </button>
        </div>

        <div className="chat-composer__group">
          <button
            type="button"
            className={`chat-composer__action${
              voiceStatus === 'recording' ? ' chat-composer__action--active' : ''
            }`}
            aria-label={
              voiceStatus === 'recording'
                ? 'Stop voice recording'
                : 'Voice input'
            }
            aria-pressed={voiceStatus === 'recording'}
            title={
              voiceStatus === 'recording'
                ? 'Stop microphone'
                : 'Start voice input (Browser Speech preview — AWS Transcribe planned)'
            }
            disabled={isGenerating}
            onClick={handleVoiceToggle}
          >
            {voiceStatus === 'recording' ? (
              <MicOff size={16} strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <Mic size={16} strokeWidth={1.9} aria-hidden="true" />
            )}
            <span>{voiceStatus === 'recording' ? 'Cancel' : 'Voice'}</span>
          </button>

          <button
            type="button"
            className="chat-composer__send"
            aria-label={isGenerating ? 'Generating response' : 'Send question'}
            title={
              isEmpty
                ? 'Enter a question to send'
                : 'Send question (Enter)'
            }
            disabled={!canSubmit}
            onClick={handleSubmit}
          >
            {isGenerating ? (
              <Loader2
                size={18}
                strokeWidth={2.2}
                className="chat-composer__spinner"
                aria-hidden="true"
              />
            ) : (
              <ArrowUp size={18} strokeWidth={2.2} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
