import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface SearchEntity {
  id: string;
  name: string;
  typeLabel: string;
  jurisdiction: string | null;
  aliases: string[];
}

export interface SearchAccount {
  platform: 'google' | 'meta';
  platformId: string;
  name: string;
  /** Entidad del catálogo a la que está vinculada con una fuente. */
  entity: string | null;
  /** Tiene ficha propia en el sitio. */
  page: boolean;
}

interface SearchIndex {
  entities: SearchEntity[];
  accounts: SearchAccount[];
}

const EMPTY_INDEX: SearchIndex = { entities: [], accounts: [] };
type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface SearchResult {
  key: string;
  href: string;
  external: boolean;
  name: string;
  detail: string;
}

const MAX_ENTITIES = 10;
const MAX_ACCOUNTS = 15;

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Menor puntaje = mejor coincidencia; null = no coincide. */
function scoreText(text: string, query: string): number | null {
  if (text === query) return 0;
  if (text.startsWith(query)) return 1;
  if (` ${text}`.includes(` ${query}`)) return 2;
  return query.split(' ').every((token) => text.includes(token)) ? 3 : null;
}

function getLibraryUrl({ platform, platformId }: SearchAccount): string {
  return platform === 'google'
    ? `https://adstransparency.google.com/advertiser/${platformId}?region=AR`
    : `https://www.facebook.com/ads/library/?active_status=all&ad_type=political_and_issue_ads&country=AR&view_all_page_id=${platformId}`;
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}

export const SearchModal: React.FC = () => {
  const [{ entities, accounts }, setIndex] = useState<SearchIndex>(EMPTY_INDEX);
  const [status, setStatus] = useState<LoadStatus>('idle');
  const statusRef = useRef<LoadStatus>('idle');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLAnchorElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    // El índice se descarga la primera vez que se abre el buscador
    const load = async () => {
      if (statusRef.current === 'loading' || statusRef.current === 'ready') return;
      const update = (next: LoadStatus) => {
        statusRef.current = next;
        setStatus(next);
      };
      update('loading');
      try {
        const response = await fetch('/buscador.json');
        if (!response.ok) throw new Error(String(response.status));
        setIndex((await response.json()) as SearchIndex);
        update('ready');
      } catch {
        update('error');
      }
    };
    const open = () => {
      void load();
      const dialog = dialogRef.current;
      if (!dialog || dialog.open) return;
      setQuery('');
      setActiveIndex(0);
      dialog.showModal();
      inputRef.current?.focus();
      document.documentElement.style.overflow = 'hidden';
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      const isShortcut =
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'k';
      const isSlash =
        event.key === '/' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !isEditable(event.target);
      if (isShortcut || isSlash) {
        event.preventDefault();
        open();
      }
    };
    // Los botones viven en los headers estáticos (escritorio y móvil) de Layout.astro
    const handleClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-search-open]')) open();
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('click', handleClick);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('click', handleClick);
      document.documentElement.style.overflow = '';
    };
  }, []);

  const index = useMemo(
    () => ({
      entities: entities.map((entity) => ({
        entity,
        name: normalize(entity.name),
        aliases: entity.aliases.map((alias) => ({ alias, text: normalize(alias) })),
        full: normalize(
          [entity.name, entity.typeLabel, entity.jurisdiction ?? '', ...entity.aliases].join(' ')
        ),
      })),
      accounts: accounts.map((account) => ({ account, name: normalize(account.name) })),
    }),
    [entities, accounts]
  );

  const { entityResults, accountResults } = useMemo(() => {
    const q = normalize(query);
    const matchedEntities: Array<{ score: number; result: SearchResult }> = [];
    const matchedAccounts: Array<{ score: number; result: SearchResult }> = [];

    for (const { entity, name, aliases, full } of index.entities) {
      let score = q ? scoreText(name, q) : 0;
      let matchedAlias: string | null = null;
      if (score === null || score > 0) {
        for (const { alias, text } of aliases) {
          const aliasScore = scoreText(text, q);
          if (aliasScore !== null && (score === null || aliasScore + 0.5 < score)) {
            score = aliasScore + 0.5;
            matchedAlias = alias;
          }
        }
      }
      if (score === null && scoreText(full, q) !== null) score = 4;
      if (score === null) continue;

      matchedEntities.push({
        score,
        result: {
          key: `entity:${entity.id}`,
          href: `/entidad/${entity.id}`,
          external: false,
          name: entity.name,
          detail: [
            entity.typeLabel,
            entity.jurisdiction && `Jurisdicción ${entity.jurisdiction}`,
            matchedAlias && `Alias: ${matchedAlias}`,
          ]
            .filter(Boolean)
            .join(' · '),
        },
      });
    }

    if (q) {
      for (const { account, name } of index.accounts) {
        const score =
          account.platformId.toLowerCase() === query.trim().toLowerCase() ? 0 : scoreText(name, q);
        if (score === null) continue;
        matchedAccounts.push({
          score,
          result: {
            key: `${account.platform}:${account.platformId}`,
            href: account.page ? `/cuenta/${account.platform}-${account.platformId}` : getLibraryUrl(account),
            external: !account.page,
            name: account.name,
            detail: `${account.entity ? `Vinculada a ${account.entity}` : 'Sin afiliación verificada'} · ${account.platform === 'meta' ? 'Meta Ads' : 'Google Ads'}`,
          },
        });
      }
    }

    // Array.prototype.sort es estable: a igual puntaje se conserva el orden de origen
    const rank = (list: Array<{ score: number; result: SearchResult }>, max: number) =>
      list
        .sort((a, b) => a.score - b.score)
        .slice(0, max)
        .map((item) => item.result);

    return {
      entityResults: rank(matchedEntities, MAX_ENTITIES),
      accountResults: rank(matchedAccounts, MAX_ACCOUNTS),
    };
  }, [index, query]);

  const total = entityResults.length + accountResults.length;

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, query]);

  const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || total === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((i) => (i + 1) % total);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((i) => (i - 1 + total) % total);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      activeRef.current?.click();
    }
  };

  const renderGroup = (title: string, results: SearchResult[], offset: number) =>
    results.length > 0 && (
      <div role="group" aria-label={title}>
        <div
          aria-hidden="true"
          className="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500"
        >
          {title}
        </div>
        {results.map((result, i) => {
          const position = offset + i;
          const isActive = position === activeIndex;
          return (
            <a
              key={result.key}
              ref={isActive ? activeRef : undefined}
              id={`search-option-${position}`}
              role="option"
              aria-selected={isActive}
              tabIndex={-1}
              href={result.href}
              {...(result.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              onMouseMove={() => setActiveIndex(position)}
              onClick={() => dialogRef.current?.close()}
              className={`flex min-h-[48px] items-center justify-between gap-3 px-4 py-2 ${
                isActive ? 'bg-slate-100' : ''
              }`}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-slate-900">
                  {result.name}
                </span>
                <span className="block truncate text-xs text-slate-500">{result.detail}</span>
              </span>
              <span className="flex-shrink-0 text-xs text-slate-500">
                {result.external ? 'Biblioteca oficial ↗' : 'Ver ficha →'}
              </span>
            </a>
          );
        })}
      </div>
    );

  return (
    <dialog
      ref={dialogRef}
      aria-label="Buscar en Pautómetro"
      onClose={() => {
        document.documentElement.style.overflow = '';
      }}
      onClick={(event) => {
        // El contenido cubre todo el diálogo: un clic sobre el propio <dialog> es en el fondo
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className="mx-auto mb-0 mt-3 w-[calc(100%-1.5rem)] max-w-xl rounded-md border border-slate-300 bg-white p-0 text-slate-900 backdrop:bg-slate-900/40 sm:mt-24"
    >
      <div className="flex max-h-[calc(100dvh-1.5rem)] flex-col sm:max-h-[70vh]">
        <div className="flex items-center gap-2 border-b border-slate-200 px-4">
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Buscar entidades y cuentas"
            aria-expanded={total > 0}
            aria-controls="search-results"
            aria-autocomplete="list"
            aria-activedescendant={total > 0 ? `search-option-${activeIndex}` : undefined}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="Partido, dirigente, organismo o cuenta"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleInputKeyDown}
            className="h-12 min-w-0 flex-1 bg-transparent text-base text-slate-900 outline-none placeholder:text-slate-500"
          />
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="min-h-[40px] flex-shrink-0 px-1 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            Cerrar
          </button>
        </div>

        <div
          id="search-results"
          role="listbox"
          aria-label="Resultados"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2"
        >
          {renderGroup('Entidades oficiales', entityResults, 0)}
          {renderGroup('Cuentas anunciantes', accountResults, entityResults.length)}
        </div>

        <p role="status" className={total > 0 ? 'sr-only' : 'px-4 pb-6 pt-4 text-sm text-slate-600'}>
          {total > 0
            ? `${total} resultados`
            : status === 'ready'
              ? 'Sin coincidencias en el catálogo de entidades ni en las cuentas publicadas en el sitio.'
              : status === 'error'
                ? 'No se pudo descargar el índice del buscador. Cerrar y volver a abrir para reintentar.'
                : 'Cargando el índice del buscador.'}
        </p>
      </div>
    </dialog>
  );
};

export default SearchModal;
