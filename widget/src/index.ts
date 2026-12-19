export type WidgetLanguage = 'EN' | 'HI' | 'Hinglish';
export type WidgetPlacement = 'bottom-right' | 'bottom-left';

export interface AUCompassWidgetConfig {
  apiBaseUrl?: string;
  apiVersion?: string;
  placement?: WidgetPlacement;
  primaryColor?: string;
  accentColor?: string;
  brandName?: string;
  defaultLanguage?: WidgetLanguage;
  placeholder?: string;
}

interface CitationItem {
  title: string;
  url: string;
  effective_date: string;
  status: string;
}

interface WidgetMessage {
  role: 'user' | 'assistant';
  text: string;
  citations?: CitationItem[];
  followUps?: string[];
  badge?: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length?: number;
  0: SpeechRecognitionAlternativeLike;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function normalizeWidgetVoiceText(text: string): string {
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

const STARTER_PROMPTS: readonly string[] = [
  'Documents to open an account?',
  'Compare AU savings account variants',
  'Where can I find the latest service charges?',
  'AU bank me khata kaise khole?',
];

const LOCAL_FALLBACK_ENTRIES: ReadonlyArray<{
  keywords: string[];
  text: string;
  citations: CitationItem[];
  followUps: string[];
  badge: string;
}> = [
  {
    keywords: ['open', 'document', 'documents', 'kyc', 'khata', 'khol', 'खाता', 'दस्तावेज'],
    text: 'Opening an AU Bank savings account requires PAN (or Form 60), an Officially Valid Document (Aadhaar, Passport, Voter ID, or Driving Licence), and an Aadhaar-linked mobile number for Video KYC (vKYC) or branch onboarding.',
    citations: [
      {
        title: 'AU Bank — Savings Account Opening & KYC',
        url: 'https://www.au.bank.in/personal-banking/savings-account',
        effective_date: '2026-01-15',
        status: 'CURRENT',
      },
    ],
    followUps: ['Compare AU savings account variants', 'Where can I find the latest service charges?'],
    badge: 'Offline Fallback Preview — API Unavailable',
  },
  {
    keywords: ['charge', 'charges', 'fee', 'fees', 'schedule', 'shulk', 'शुल्क'],
    text: 'You can verify product-specific tariffs on AU Bank’s official Service Fees & Schedule of Charges page. Digital NEFT/RTGS transfers via AU 0101 App / NetBanking carry zero online fee; branch-assisted and card tariffs follow the active schedule.',
    citations: [
      {
        title: 'AU Bank — Service Fees & Schedule of Charges (v2)',
        url: 'https://www.au.bank.in/service-fee',
        effective_date: '2026-01-01',
        status: 'CURRENT',
      },
    ],
    followUps: ['What are AU savings account variants?', 'What are NEFT, RTGS and IMPS limits?'],
    badge: 'Offline Fallback Preview — API Unavailable',
  },
  {
    keywords: ['compare', 'variant', 'variants', 'zenith', 'lit', 'card', 'savings'],
    text: 'AU Bank offers Digital Savings (Video KYC, digital-first), Regular Savings (branch + digital with location-tier AMB/AQB), and Royale Savings (relationship tier). For credit cards, Zenith+ offers premium travel/lounge perks while LIT offers customisable 90-day feature packs.',
    citations: [
      {
        title: 'AU Bank — Savings Account Variants & KYC',
        url: 'https://www.au.bank.in/personal-banking/savings-account',
        effective_date: '2026-01-15',
        status: 'CURRENT',
      },
      {
        title: 'AU Bank — Credit Cards (Zenith+ & LIT)',
        url: 'https://www.au.bank.in/personal-banking/credit-cards',
        effective_date: '2026-01-10',
        status: 'CURRENT',
      },
    ],
    followUps: ['Documents to open an account?', 'Where can I find the latest service charges?'],
    badge: 'Offline Fallback Preview — API Unavailable',
  },
];

function buildLocalFallbackResponse(query: string): WidgetMessage {
  const lower = query.toLowerCase();
  for (const entry of LOCAL_FALLBACK_ENTRIES) {
    if (entry.keywords.some((kw) => lower.includes(kw))) {
      return {
        role: 'assistant',
        text: entry.text,
        citations: entry.citations,
        followUps: entry.followUps,
        badge: entry.badge,
      };
    }
  }
  return {
    role: 'assistant',
    text: 'I could not reach the AU Compass backend or match an offline snapshot entry for that question. Please check the official AU Bank website or Customer Care (1800 1200 1200).',
    citations: [
      {
        title: 'AU Bank — Contact Us & Customer Support',
        url: 'https://www.au.bank.in/contact-us',
        effective_date: '2026-01-01',
        status: 'CURRENT',
      },
    ],
    followUps: ['Documents to open an account?', 'Where can I find the latest service charges?'],
    badge: 'Offline Fallback Preview — API Unavailable',
  };
}

function appendFormattedInlineText(container: HTMLElement, rawText: string): void {
  const parts = rawText.split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const strong = document.createElement('strong');
      strong.textContent = part.slice(2, -2);
      container.appendChild(strong);
    } else if (part) {
      container.appendChild(document.createTextNode(part));
    }
  }
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export class AUCompassElement extends HTMLElement {
  private shadow: ShadowRoot;
  private isOpen = false;
  private isLoading = false;
  private isListening = false;
  private language: WidgetLanguage = 'EN';
  private conversationId = `widget-${Math.random().toString(36).slice(2, 10)}`;
  private messages: WidgetMessage[] = [];
  private recognition: SpeechRecognitionInstance | null = null;
  private voiceDraft = '';

  static get observedAttributes(): string[] {
    return [
      'api-base-url',
      'api-version',
      'placement',
      'primary-color',
      'accent-color',
      'brand-name',
      'default-language',
      'placeholder',
    ];
  }

  constructor() {
    super();
    this.shadow = this.attachShadow({ mode: 'open' });
  }

  connectedCallback(): void {
    const defLang = this.getAttribute('default-language');
    if (defLang === 'EN' || defLang === 'HI' || defLang === 'Hinglish') {
      this.language = defLang;
    }
    this.render();
  }

  attributeChangedCallback(): void {
    if (this.isConnected) {
      this.render();
    }
  }

  private getConfig(): Required<AUCompassWidgetConfig> {
    const placementAttr = this.getAttribute('placement');
    const langAttr = this.getAttribute('default-language');
    return {
      apiBaseUrl: (this.getAttribute('api-base-url') || 'http://localhost:8000').replace(/\/$/, ''),
      apiVersion: this.getAttribute('api-version') || 'v1',
      placement: placementAttr === 'bottom-left' ? 'bottom-left' : 'bottom-right',
      primaryColor: this.getAttribute('primary-color') || '#101F35',
      accentColor: this.getAttribute('accent-color') || '#009D91',
      brandName: this.getAttribute('brand-name') || 'AU Compass',
      defaultLanguage:
        langAttr === 'HI' || langAttr === 'Hinglish' ? langAttr : 'EN',
      placeholder: this.getAttribute('placeholder') || 'Ask or speak in EN, हिं, or Hinglish...',
    };
  }

  private async submitQuery(rawQuery: string): Promise<void> {
    const query = rawQuery.trim();
    if (!query || this.isLoading) {
      return;
    }

    this.messages.push({ role: 'user', text: query });
    this.isLoading = true;
    this.render();

    const cfg = this.getConfig();
    try {
      const response = await fetch(`${cfg.apiBaseUrl}/api/${cfg.apiVersion}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          conversation_id: this.conversationId,
          preferred_language: this.language,
        }),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      const paragraphBlock = Array.isArray(data.blocks)
        ? data.blocks.find((b: { type?: string; text?: string }) => b.type === 'paragraph')
        : null;
      const listBlock = Array.isArray(data.blocks)
        ? data.blocks.find((b: { type?: string; items?: string[] }) => b.type === 'list')
        : null;
      const cardsBlock = Array.isArray(data.blocks)
        ? data.blocks.find((b: { type?: string; items?: Array<{ title?: string; summary?: string }> }) => b.type === 'cards')
        : null;
      const summaryParts: string[] = [];
      if (paragraphBlock?.text) {
        summaryParts.push(paragraphBlock.text);
      }
      if (listBlock?.items?.length) {
        summaryParts.push(listBlock.items.slice(0, 2).join(' • '));
      }
      if (cardsBlock?.items?.length) {
        summaryParts.push(
          cardsBlock.items
            .slice(0, 2)
            .map((c: { title?: string; summary?: string }) => `• ${c.title}: ${c.summary}`)
            .join('\n'),
        );
      }

      const updatedDate =
        typeof data.updated_date === 'string' && data.updated_date
          ? data.updated_date
          : Array.isArray(data.citations) && data.citations[0]?.effective_date
            ? String(data.citations[0].effective_date)
            : '';

      const claimsBadge =
        data.verification && typeof data.verification.claims_supported === 'number'
          ? ` · ${data.verification.claims_supported}/${data.verification.claims_checked} claims verified`
          : '';

      this.messages.push({
        role: 'assistant',
        text: summaryParts.join('\n\n') || data.verification_label || 'Verified response received.',
        citations:
          data.show_citations === true && Array.isArray(data.citations)
            ? data.citations
            : [],
        followUps: Array.isArray(data.follow_up_questions) ? data.follow_up_questions : [],
        badge: `${data.verification_label ?? 'Verified'}${updatedDate ? ` · Updated: ${updatedDate}` : ''}${claimsBadge}`,
      });
    } catch {
      this.messages.push(buildLocalFallbackResponse(query));
    } finally {
      this.isLoading = false;
      this.render();
    }
  }

  private toggleVoice(): void {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      this.messages.push({
        role: 'assistant',
        text: 'Voice dictation uses the Web Speech API, which is not supported in this browser. Please type your query.',
      });
      this.render();
      return;
    }

    if (this.isListening && this.recognition) {
      this.recognition.stop();
      this.isListening = false;
      this.render();
      return;
    }

    const rec = new Ctor();
    rec.lang = this.language === 'HI' ? 'hi-IN' : 'en-IN';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    this.voiceDraft = '';
    let submitted = false;

    rec.onresult = (event) => {
      const parts: string[] = [];
      for (let i = 0; i < event.results.length; i += 1) {
        const phrase = event.results[i]?.[0]?.transcript?.trim();
        if (!phrase) continue;
        const prev = parts[parts.length - 1];
        if (!prev || prev.toLowerCase() !== phrase.toLowerCase()) {
          parts.push(phrase);
        }
      }
      this.voiceDraft = normalizeWidgetVoiceText(parts.join(' '));
      const inputEl = this.shadow.querySelector('.input') as HTMLInputElement | null;
      if (inputEl) {
        inputEl.value = this.voiceDraft;
      }
    };
    rec.onerror = () => {
      this.isListening = false;
      this.recognition = null;
      this.render();
    };
    rec.onend = () => {
      this.isListening = false;
      this.recognition = null;
      const finalText = this.voiceDraft.trim();
      this.voiceDraft = '';
      if (finalText && !submitted) {
        submitted = true;
        void this.submitQuery(finalText);
      } else {
        this.render();
      }
    };
    this.recognition = rec;
    this.isListening = true;
    this.render();
    rec.start();
  }

  private render(): void {
    const cfg = this.getConfig();
    const sideRule = cfg.placement === 'bottom-left' ? 'left: 20px;' : 'right: 20px;';

    this.shadow.innerHTML = '';

    const style = document.createElement('style');
    style.textContent = `
      :host {
        position: fixed;
        bottom: 20px;
        ${sideRule}
        z-index: 2147483000;
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        color: #101f35;
      }
      * { box-sizing: border-box; }
      .launcher {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        padding: 12px 18px;
        border-radius: 9999px;
        border: 1px solid rgba(255,255,255,0.18);
        background: ${cfg.primaryColor};
        color: #ffffff;
        font-weight: 600;
        font-size: 14px;
        cursor: pointer;
        box-shadow: 0 12px 28px rgba(16,31,53,0.28);
      }
      .launcher:hover { filter: brightness(1.08); }
      .launcher-dot {
        width: 10px;
        height: 10px;
        border-radius: 999px;
        background: ${cfg.accentColor};
        box-shadow: 0 0 0 3px rgba(0,157,145,0.25);
      }
      .panel {
        width: min(390px, calc(100vw - 24px));
        height: min(560px, calc(100vh - 96px));
        margin-bottom: 12px;
        border-radius: 16px;
        background: #ffffff;
        border: 1px solid #d2dce7;
        box-shadow: 0 18px 44px rgba(16,31,53,0.22);
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .header {
        background: ${cfg.primaryColor};
        color: #ffffff;
        padding: 12px 14px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .brand { font-weight: 700; font-size: 15px; display: flex; align-items: center; gap: 8px; }
      .langs { display: flex; gap: 4px; }
      .lang-btn {
        background: rgba(255,255,255,0.12);
        border: 1px solid rgba(255,255,255,0.18);
        color: #e2e8f0;
        font-size: 11px;
        padding: 3px 7px;
        border-radius: 999px;
        cursor: pointer;
      }
      .lang-btn.active {
        background: ${cfg.accentColor};
        color: #ffffff;
        border-color: ${cfg.accentColor};
        font-weight: 600;
      }
      .close-btn {
        background: transparent;
        border: none;
        color: #c2d0df;
        font-size: 18px;
        cursor: pointer;
        padding: 2px 6px;
      }
      .body {
        flex: 1;
        overflow-y: auto;
        padding: 12px;
        background: #f5f7fa;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .starters { display: flex; flex-wrap: wrap; gap: 6px; }
      .chip {
        background: #ffffff;
        border: 1px solid #d2dce7;
        border-radius: 999px;
        padding: 6px 10px;
        font-size: 12px;
        color: #173f5f;
        cursor: pointer;
        text-align: left;
      }
      .chip:hover { border-color: ${cfg.accentColor}; color: ${cfg.accentColor}; }
      .msg {
        max-width: 90%;
        padding: 10px 12px;
        border-radius: 12px;
        font-size: 13px;
        line-height: 1.45;
        white-space: pre-line;
      }
      .msg.user {
        align-self: flex-end;
        background: ${cfg.primaryColor};
        color: #ffffff;
      }
      .msg.assistant {
        align-self: flex-start;
        background: #ffffff;
        border: 1px solid #e2e8f0;
        color: #101f35;
      }
      .badge {
        font-size: 11px;
        color: ${cfg.accentColor};
        font-weight: 600;
        margin-bottom: 4px;
      }
      .citations {
        margin-top: 8px;
        padding-top: 6px;
        border-top: 1px solid #e2e8f0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .citation-link {
        font-size: 11.5px;
        color: #173f5f;
        text-decoration: none;
        font-weight: 600;
      }
      .citation-link:hover { text-decoration: underline; color: ${cfg.accentColor}; }
      .footer {
        padding: 10px;
        border-top: 1px solid #e2e8f0;
        background: #ffffff;
        display: flex;
        gap: 6px;
        align-items: center;
      }
      .input {
        flex: 1;
        border: 1px solid #d2dce7;
        border-radius: 10px;
        padding: 8px 10px;
        font-size: 13px;
        outline: none;
      }
      .input:focus { border-color: ${cfg.accentColor}; }
      .icon-btn {
        border: none;
        border-radius: 10px;
        padding: 8px 11px;
        cursor: pointer;
        font-size: 13px;
        font-weight: 600;
      }
      .mic-btn {
        background: ${this.isListening ? '#c53030' : '#f2b84b'};
        color: ${this.isListening ? '#ffffff' : '#101f35'};
      }
      .send-btn {
        background: ${cfg.accentColor};
        color: #ffffff;
      }
      .disclaimer {
        font-size: 10.5px;
        color: #526174;
        text-align: center;
        padding: 4px 8px 8px;
        background: #ffffff;
      }
    `;
    this.shadow.appendChild(style);

    if (this.isOpen) {
      const panel = document.createElement('section');
      panel.className = 'panel';
      panel.setAttribute('aria-label', `${cfg.brandName} conversational assistant`);

      // Header
      const header = document.createElement('div');
      header.className = 'header';

      const brand = document.createElement('div');
      brand.className = 'brand';
      const dot = document.createElement('span');
      dot.className = 'launcher-dot';
      const brandLabel = document.createElement('span');
      brandLabel.textContent = cfg.brandName;
      brand.append(dot, brandLabel);

      const langs = document.createElement('div');
      langs.className = 'langs';
      for (const code of ['EN', 'HI', 'Hinglish'] as const) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `lang-btn${this.language === code ? ' active' : ''}`;
        btn.textContent = code === 'HI' ? 'हिं' : code;
        btn.addEventListener('click', () => {
          this.language = code;
          this.render();
        });
        langs.appendChild(btn);
      }

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'close-btn';
      closeBtn.setAttribute('aria-label', 'Close assistant');
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', () => {
        this.isOpen = false;
        this.render();
      });

      header.append(brand, langs, closeBtn);
      panel.appendChild(header);

      // Body
      const body = document.createElement('div');
      body.className = 'body';

      if (this.messages.length === 0) {
        const welcome = document.createElement('div');
        welcome.className = 'msg assistant';
        welcome.textContent =
          'Ask anything about AU Bank savings accounts, KYC documents, cards, fixed deposits, or service charges — answered from official pages with citations.';
        body.appendChild(welcome);

        const starters = document.createElement('div');
        starters.className = 'starters';
        for (const prompt of STARTER_PROMPTS) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'chip';
          chip.textContent = prompt;
          chip.addEventListener('click', () => void this.submitQuery(prompt));
          starters.appendChild(chip);
        }
        body.appendChild(starters);
      } else {
        for (const msg of this.messages) {
          const bubble = document.createElement('div');
          bubble.className = `msg ${msg.role}`;

          if (msg.badge) {
            const badgeEl = document.createElement('div');
            badgeEl.className = 'badge';
            badgeEl.textContent = msg.badge;
            bubble.appendChild(badgeEl);
          }

          const textEl = document.createElement('div');
          appendFormattedInlineText(textEl, msg.text);
          bubble.appendChild(textEl);

          if (msg.citations && msg.citations.length > 0) {
            const citWrap = document.createElement('div');
            citWrap.className = 'citations';
            for (const c of msg.citations) {
              if (!/^https?:\/\//i.test(c.url)) continue;
              const link = document.createElement('a');
              link.className = 'citation-link';
              link.href = c.url;
              link.target = '_blank';
              link.rel = 'noopener noreferrer';
              link.textContent = `Source: ${c.title} (${c.effective_date}) ↗`;
              citWrap.appendChild(link);
            }
            bubble.appendChild(citWrap);
          }

          if (msg.followUps && msg.followUps.length > 0) {
            const fWrap = document.createElement('div');
            fWrap.className = 'starters';
            fWrap.style.marginTop = '8px';
            for (const q of msg.followUps) {
              const qBtn = document.createElement('button');
              qBtn.type = 'button';
              qBtn.className = 'chip';
              qBtn.textContent = q;
              qBtn.addEventListener('click', () => void this.submitQuery(q));
              fWrap.appendChild(qBtn);
            }
            bubble.appendChild(fWrap);
          }

          body.appendChild(bubble);
        }
      }

      if (this.isLoading) {
        const loading = document.createElement('div');
        loading.className = 'msg assistant';
        loading.textContent = 'Verifying official AU Bank sources...';
        body.appendChild(loading);
      }

      panel.appendChild(body);

      // Footer
      const form = document.createElement('form');
      form.className = 'footer';
      const input = document.createElement('input');
      input.type = 'text';
      input.id = 'au-compass-widget-input';
      input.name = 'query';
      input.className = 'input';
      input.placeholder = cfg.placeholder;
      input.setAttribute('aria-label', 'Ask AU Compass');

      const micBtn = document.createElement('button');
      micBtn.type = 'button';
      micBtn.className = 'icon-btn mic-btn';
      micBtn.title = this.isListening ? 'Stop voice input' : 'Voice search';
      micBtn.textContent = this.isListening ? 'Stop' : 'Mic';
      micBtn.addEventListener('click', () => this.toggleVoice());

      const sendBtn = document.createElement('button');
      sendBtn.type = 'submit';
      sendBtn.className = 'icon-btn send-btn';
      sendBtn.textContent = 'Ask';

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        void this.submitQuery(input.value);
        input.value = '';
      });

      form.append(input, micBtn, sendBtn);
      panel.appendChild(form);

      const disc = document.createElement('div');
      disc.className = 'disclaimer';
      disc.textContent =
        'Public info only · Never share PINs, OTPs, CVVs, or account numbers.';
      panel.appendChild(disc);

      this.shadow.appendChild(panel);
      body.scrollTop = body.scrollHeight;
    }

    const launcher = document.createElement('button');
    launcher.type = 'button';
    launcher.className = 'launcher';
    launcher.setAttribute('aria-expanded', String(this.isOpen));
    const lDot = document.createElement('span');
    lDot.className = 'launcher-dot';
    const lText = document.createElement('span');
    lText.textContent = this.isOpen ? `Close ${cfg.brandName}` : `Ask ${cfg.brandName}`;
    launcher.append(lDot, lText);
    launcher.addEventListener('click', () => {
      this.isOpen = !this.isOpen;
      this.render();
    });
    this.shadow.appendChild(launcher);
  }
}

export function registerAUCompassWidget(tagName = 'au-compass-widget'): void {
  if (typeof window !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, AUCompassElement);
  }
}

export function initAUCompass(config: AUCompassWidgetConfig = {}): AUCompassElement {
  registerAUCompassWidget();
  const existing = document.querySelector('au-compass-widget') as AUCompassElement | null;
  const el = existing ?? (document.createElement('au-compass-widget') as AUCompassElement);

  if (config.apiBaseUrl) el.setAttribute('api-base-url', config.apiBaseUrl);
  if (config.apiVersion) el.setAttribute('api-version', config.apiVersion);
  if (config.placement) el.setAttribute('placement', config.placement);
  if (config.primaryColor) el.setAttribute('primary-color', config.primaryColor);
  if (config.accentColor) el.setAttribute('accent-color', config.accentColor);
  if (config.brandName) el.setAttribute('brand-name', config.brandName);
  if (config.defaultLanguage) el.setAttribute('default-language', config.defaultLanguage);
  if (config.placeholder) el.setAttribute('placeholder', config.placeholder);

  if (!existing) {
    document.body.appendChild(el);
  }
  return el;
}

registerAUCompassWidget();

if (typeof window !== 'undefined') {
  (window as unknown as { AUCompass?: { init: typeof initAUCompass } }).AUCompass = {
    init: initAUCompass,
  };
}
