import type { BankingInfoCardData } from '../../types/conversation';
import './BankingInfoCard.css';

export interface BankingInfoCardProps {
  card: BankingInfoCardData;
}

const URL_SPLIT_RE = /(https?:\/\/[^\s)]+)/gi;

function renderValueWithLinks(value: string) {
  const parts = value.split(URL_SPLIT_RE);
  if (parts.length === 1) return value;
  return parts.map((part, idx) =>
    /^https?:\/\//i.test(part) ? (
      <a
        key={`${part}-${idx}`}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        className="banking-card__link"
      >
        {part}
      </a>
    ) : (
      part
    ),
  );
}

export function BankingInfoCard({ card }: BankingInfoCardProps) {
  return (
    <article className="banking-card">
      <div className="banking-card__header">
        {card.category ? (
          <span className="banking-card__category">{card.category}</span>
        ) : null}
        <h4 className="banking-card__title">{card.title}</h4>
        <p className="banking-card__summary">{card.summary}</p>
      </div>

      {card.highlights && card.highlights.length > 0 ? (
        <dl className="banking-card__highlights">
          {card.highlights.map((item) => (
            <div key={item.label} className="banking-card__row">
              <dt className="banking-card__label">{item.label}</dt>
              <dd className="banking-card__value">
                {renderValueWithLinks(item.value)}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </article>
  );
}
