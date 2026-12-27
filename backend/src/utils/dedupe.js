const TRACKING_PARAM = /^(utm_.*|fbclid|gclid|mc_cid|mc_eid|ref|ref_src|source|cmpid|ftag|at_medium|at_campaign|guccounter)$/i;
const MIN_TITLE_WORDS = 5;

// One stable form for every variant of an article's address.
const canonicalizeUrl = value => {
    let url;
    try {
        url = new URL(value);
    } catch {
        return '';
    }

    if (!['http:', 'https:'].includes(url.protocol)) return '';

    for (const name of [...url.searchParams.keys()]) {
        if (TRACKING_PARAM.test(name)) url.searchParams.delete(name);
    }
    url.searchParams.sort();

    const host = url.host.toLowerCase().replace(/^www\./, '');
    const path = url.pathname.replace(/\/(amp\/?)?$/, '');
    const query = url.searchParams.toString();

    return `${host}${path}${query ? `?${query}` : ''}`;
};

// Empty for very short titles ("Weekly roundup"), which often repeat for
// genuinely different articles.
const getTitleKey = title => {
    const words = String(title || '')
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[\u0300-\u036f'’]/g, '')
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);

    return words.length >= MIN_TITLE_WORDS ? words.join(' ') : '';
};

module.exports = { canonicalizeUrl, getTitleKey };
