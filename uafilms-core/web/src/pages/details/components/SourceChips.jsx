import React, { useMemo, useState } from 'react';
import { favoriteCdnRank } from '../utils/sources';

const VISIBLE_LIMIT = 3;

export default function SourceChips({
  type,
  season,
  episode,
  sources,
  selectedSource,
  onSourceChange,
  loadingSources,
  findBestSource,
}) {
  const [expanded, setExpanded] = useState(false);

  const uniqueCdns = useMemo(() => {
    const cdnMap = new Map();
    for (const s of sources) {
      const key = s.provider?.id || s.provider?.name || 'unknown';
      if (!cdnMap.has(key)) cdnMap.set(key, s);
    }
    return Array.from(cdnMap.values()).sort((a, b) => favoriteCdnRank(a) - favoriteCdnRank(b));
  }, [sources]);

  const selectedId = selectedSource?.provider?.id;
  const ordered = useMemo(() => {
    const selected = uniqueCdns.find((s) => s.provider?.id === selectedId);
    return [selected, ...uniqueCdns.filter((s) => s !== selected)].filter(Boolean);
  }, [uniqueCdns, selectedId]);

  const visible = expanded ? ordered : ordered.slice(0, VISIBLE_LIMIT);

  const select = (src) => {
    if (selectedSource?.provider?.id === src.provider?.id) return;
    const cdnSources = sources.filter((s) => s.provider?.id === src.provider?.id);
    onSourceChange(findBestSource(cdnSources) || src);
  };

  return (
    <div className="source-chips">
      <div className="source-chips__head">
        <h6>
          Джерела {type === 'tv' && `(Сезон ${season}, Серія ${episode})`}
          {ordered.length > 1 && <span className="source-chips__count">{ordered.length}</span>}
        </h6>
        {loadingSources && <progress className="circle small indeterminate"></progress>}
      </div>

      {visible.length > 0 ? (
        <div className="source-chips__list">
          {visible.map((src, index) => {
            const isSelected = src.provider?.id === selectedId;
            const isFavorite = favoriteCdnRank(src) !== Number.POSITIVE_INFINITY;
            return (
              <button
                key={src.provider?.id || index}
                type="button"
                className={`chip ${isSelected ? 'primary' : 'border surface-container-low'}`}
                onClick={() => select(src)}
                aria-pressed={isSelected}
                title={isSelected ? 'Поточне джерело' : `Перейти на ${src.provider?.name || src.provider?.id}`}
              >
                {isFavorite && (
                  <span className="provider-favorite-star" title="Улюблений CDN" aria-label="Улюблений CDN">★</span>
                )}
                <span>{src.provider?.name || src.provider?.id}</span>
              </button>
            );
          })}

          {ordered.length > VISIBLE_LIMIT && (
            <button
              type="button"
              className="chip border surface-container-low source-chips__more"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              title={expanded ? 'Згорнути список джерел' : 'Показати всі джерела'}
            >
              <i aria-hidden="true">{expanded ? 'expand_less' : 'expand_more'}</i>
              <span>{expanded ? 'Менше' : `+${ordered.length - VISIBLE_LIMIT}`}</span>
            </button>
          )}
        </div>
      ) : (
        !loadingSources && (
          <div className="error-text">Джерела не знайдені або недоступні</div>
        )
      )}
    </div>
  );
}
