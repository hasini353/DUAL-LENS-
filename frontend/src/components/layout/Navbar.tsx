import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Languages,
  LogOut,
  PanelLeftOpen,
  User,
} from 'lucide-react';
import compassEmblem from '../../assets/compass-emblem.svg';
import type { LanguagePreference } from '../../types/conversation';
import {
  AuthModal,
  type AuthMode,
  type AuthUserProfile,
} from './AuthModal';
import './Navbar.css';

const ACTIVE_USER_KEY = 'au_compass_active_user_v1';

function loadActiveUser(): AuthUserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthUserProfile;
    return parsed?.email && parsed?.name ? parsed : null;
  } catch {
    return null;
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'AU';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface LanguageOption {
  code: LanguagePreference;
  label: string;
  glyph: string;
}

const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { code: 'AUTO', label: 'Auto (EN / हिं / Hinglish)', glyph: 'AI' },
  { code: 'EN', label: 'English', glyph: 'Aa' },
  { code: 'HI', label: 'हिन्दी', glyph: 'अ' },
  { code: 'Hinglish', label: 'Hinglish', glyph: 'A·अ' },
];

export interface NavbarProps {
  selectedLanguage: LanguagePreference;
  currentUser: AuthUserProfile | null;
  onUserChange: (user: AuthUserProfile | null) => void;
  onSelectLanguage: (lang: LanguagePreference) => void;
  onOpenMobileSidebar: () => void;
}

export function Navbar({
  selectedLanguage,
  currentUser,
  onUserChange,
  onSelectLanguage,
  onOpenMobileSidebar,
}: NavbarProps) {
  const [langOpen, setLangOpen] = useState<boolean>(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState<boolean>(false);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const utilitiesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      if (currentUser) {
        window.localStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(currentUser));
      } else {
        window.localStorage.removeItem(ACTIVE_USER_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [currentUser]);

  useEffect(() => {
    if (!langOpen && !profileMenuOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (
        utilitiesRef.current &&
        !utilitiesRef.current.contains(event.target as Node)
      ) {
        setLangOpen(false);
        setProfileMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLangOpen(false);
        setProfileMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [langOpen, profileMenuOpen]);

  const openAuthModal = (mode: AuthMode) => {
    setLangOpen(false);
    setProfileMenuOpen(false);
    setAuthMode(mode);
    setAuthModalOpen(true);
  };

  return (
    <header className="navbar" aria-label="AU Compass header">
      <div className="navbar__left">
        <button
          type="button"
          className="navbar__sidebar-toggle"
          aria-label="Open chat history"
          title="Open chat history"
          onClick={onOpenMobileSidebar}
        >
          <PanelLeftOpen size={18} strokeWidth={1.9} aria-hidden="true" />
        </button>

        <div className="navbar__brand">
          <img
            src={compassEmblem}
            alt="AU Compass logo"
            className="navbar__logo"
            width={28}
            height={28}
          />
          <div className="navbar__brand-text">
            <span className="navbar__title">AU Compass</span>
            <span className="navbar__bank-tag">AU BANK</span>
          </div>
        </div>
      </div>

      <div className="navbar__utilities" ref={utilitiesRef}>
        <div className="navbar__popover-wrap">
          <button
            type="button"
            className={`lang-switcher__trigger${
              langOpen ? ' lang-switcher__trigger--open' : ''
            }`}
            aria-haspopup="listbox"
            aria-expanded={langOpen}
            aria-label={`Select language (current: ${selectedLanguage})`}
            title="Switch language"
            onClick={() => {
              setProfileMenuOpen(false);
              setLangOpen((prev) => !prev);
            }}
          >
            <Languages
              size={16}
              strokeWidth={2}
              className="lang-switcher__icon"
              aria-hidden="true"
            />
            <span className="lang-switcher__code">{selectedLanguage}</span>
            <ChevronDown
              size={14}
              strokeWidth={2}
              className="lang-switcher__chevron"
              aria-hidden="true"
            />
          </button>

          <div
            className={`navbar__popover lang-switcher__menu${
              langOpen ? ' navbar__popover--open' : ''
            }`}
            role="listbox"
            aria-label="Language options"
          >
            {LANGUAGE_OPTIONS.map((option) => {
              const isActive = option.code === selectedLanguage;
              return (
                <button
                  key={option.code}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  className={`lang-switcher__option${
                    isActive ? ' lang-switcher__option--active' : ''
                  }`}
                  onClick={() => {
                    onSelectLanguage(option.code);
                    setLangOpen(false);
                  }}
                >
                  <span className="lang-switcher__option-main">
                    <span className="lang-switcher__glyph">{option.glyph}</span>
                    <span className="lang-switcher__label">{option.label}</span>
                  </span>
                  {isActive ? (
                    <Check
                      size={14}
                      strokeWidth={2.4}
                      className="lang-switcher__check"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {currentUser ? (
          <div className="navbar__popover-wrap">
            <button
              type="button"
              className="navbar__user-pill"
              aria-haspopup="menu"
              aria-expanded={profileMenuOpen}
              aria-label={`Signed in as ${currentUser.name}`}
              onClick={() => {
                setLangOpen(false);
                setProfileMenuOpen((prev) => !prev);
              }}
            >
              <span className="navbar__avatar">{getInitials(currentUser.name)}</span>
              <span className="navbar__user-name">{currentUser.name}</span>
              <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
            </button>

            <div
              className={`navbar__popover navbar__profile-menu${
                profileMenuOpen ? ' navbar__popover--open' : ''
              }`}
              role="menu"
              aria-label="Account menu"
            >
              <div className="navbar__profile-summary">
                <span className="navbar__profile-name">{currentUser.name}</span>
                <span className="navbar__profile-email">{currentUser.email}</span>
              </div>
              <div className="navbar__menu-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="navbar__profile-signout"
                onClick={() => {
                  setProfileMenuOpen(false);
                  onUserChange(null);
                }}
              >
                <LogOut size={14} strokeWidth={2} aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="navbar__auth-group">
            <button
              type="button"
              className="navbar__auth-btn"
              onClick={() => openAuthModal('login')}
            >
              Log in
            </button>
            <button
              type="button"
              className="navbar__auth-btn navbar__auth-btn--primary"
              onClick={() => openAuthModal('signup')}
            >
              Sign up
            </button>
            <button
              type="button"
              className="navbar__profile"
              aria-label="Log in or Sign up"
              title="Log in / Sign up"
              onClick={() => openAuthModal('login')}
            >
              <User size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <AuthModal
        open={authModalOpen}
        initialMode={authMode}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(user) => onUserChange(user)}
      />
    </header>
  );
}

export { loadActiveUser };
