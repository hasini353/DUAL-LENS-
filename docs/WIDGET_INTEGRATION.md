# AU Compass — Embeddable Widget Integration Guide

AU Compass ships a zero-CSS-leak **Shadow DOM Web Component** (`<au-compass-widget>`) packaged under `widget/`.

## Build Artifacts (`widget/dist/`)
```powershell
cd widget
npm ci
npm run build
```
Generates:
- `dist/au-compass-widget.umd.js` (script-tag bundle)
- `dist/au-compass-widget.es.js` (ES module / npm bundle)
- `dist/index.d.ts` (TypeScript type declarations)

## Option 1: Script Snippet Drop-In
Host `dist/au-compass-widget.umd.js` on your static host or CDN and add:
```html
<script src="/dist/au-compass-widget.umd.js"></script>
<script>
  window.AUCompass.init({
    apiBaseUrl: 'https://your-au-compass-api.example.com',
    apiVersion: 'v1',
    placement: 'bottom-right',
    primaryColor: '#0B1F33',
    accentColor: '#00A6A6',
    brandName: 'AU Compass',
    defaultLanguage: 'AUTO',
  });
</script>
```

## Option 2: npm / ES Module Import
```ts
import { initAUCompassWidget } from '@au-compass/widget';

initAUCompassWidget({
  apiBaseUrl: 'http://localhost:8000',
  apiVersion: 'v1',
  placement: 'bottom-right',
  defaultLanguage: 'AUTO',
});
```

## Independent Host Page Demo
Open `http://localhost:4173/demo.html` (served independently from the React app) to test live API calls, Shadow DOM CSS isolation, language switching (`EN` / `हिं` / `Hinglish`), voice preview, citations, and graceful offline fallback (`Offline Fallback Preview — API Unavailable` when the API is unreachable).

## Safety & Degradation Behavior
- Never executes host-page scripts or injects unescaped HTML (`textContent` / safe DOM nodes only).
- API timeouts or network failures never break the host website.
- Disclaimers remind users never to share OTPs, PINs, CVVs, passwords, or account numbers.
