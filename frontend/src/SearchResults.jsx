import React, { useEffect, useState } from 'react';
import { api } from './api';

const PAGE_SIZE = 10;
const DEBOUNCE_MS = 300;
const TABS = [['', 'All'], ['paper', 'Papers'], ['news', 'News']];

export default function SearchResults({ query, onClear, renderItem }) {
  const [type, setType] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [lastQuery, setLastQuery] = useState(query);

  // A new query always starts on its first page.
  if (query !== lastQuery) {
    setLastQuery(query);
    setPage(1);
  }

  useEffect(() => {
    // Cancelling stops slow, older responses from replacing newer ones.
    const controller = new AbortController();
    setLoading(true);

    const timer = setTimeout(async () => {
      try {
        const data = await api.search({ query, type, page, signal: controller.signal });
        setResult(data);
        setError('');
      } catch (failure) {
        if (controller.signal.aborted) return;
        // fetch() throws a TypeError when the server cannot be reached.
        setError(failure instanceof TypeError
          ? 'The server could not be reached. Check your connection and try again.'
          : failure.message);
      }
      if (!controller.signal.aborted) setLoading(false);
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, type, page, attempt]);

  const changePage = next => {
    setPage(next);
    window.scrollTo({ top: 0 });
  };

  const counts = result && {
    '': result.counts.paper + result.counts.news,
    paper: result.counts.paper,
    news: result.counts.news
  };
  const pages = result ? Math.max(1, Math.ceil(result.total / PAGE_SIZE)) : 1;

  let status = 'Searching…';
  if (error && !loading) status = '';
  else if (result && !loading) {
    status = `${result.capped ? 'More than ' : ''}${result.total} ${result.total === 1 ? 'result' : 'results'}`;
  }

  return <section className="search-page">
    <div className="welcome-heading">
      <div>
        <div className="eyebrow">SEARCH</div>
        <h1>Results for “{query}”</h1>
      </div>
      <button type="button" className="quiet-button" onClick={onClear}>Clear search</button>
    </div>

    <div className="explore-type-tabs" role="group" aria-label="Filter results">
      {TABS.map(([id, label]) => <button
        key={id}
        type="button"
        aria-pressed={type === id}
        className={`explore-type-tab ${type === id ? 'explore-type-tab-active' : ''}`}
        onClick={() => { setType(id); setPage(1); }}
      >{label}{counts && <span>{counts[id]}</span>}</button>)}
    </div>

    <p className="search-status" role="status">{status}</p>

    {error && !loading && <div className="empty-state" role="alert">
      <h3>Search didn’t work</h3>
      <p>{error}</p>
      <button type="button" className="button-secondary" onClick={() => setAttempt(value => value + 1)}>Try again</button>
    </div>}

    {!error && result && <>
      <div className={`cards-stack ${loading ? 'is-loading' : ''}`} aria-busy={loading}>
        {result.items.map(renderItem)}
      </div>
      {!loading && !result.items.length && <div className="empty-state">
        <h3>Nothing found</h3>
        <p>Try fewer or more general words, or check the spelling.</p>
      </div>}
      {pages > 1 && <div className="pagination-controls" aria-label="Search pages">
        <button type="button" className="button-secondary button-sm" disabled={page <= 1} onClick={() => changePage(page - 1)}>Previous</button>
        <span>Page {page} of {pages}</span>
        <button type="button" className="button-secondary button-sm" disabled={page >= pages} onClick={() => changePage(page + 1)}>Next</button>
      </div>}
    </>}
  </section>;
}
