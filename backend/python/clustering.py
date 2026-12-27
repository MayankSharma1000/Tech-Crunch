"""Groups news articles that report the same event, and finds related papers.

Reads {"items": [{id, title, text, source, official, publishedAt}]} from stdin
and writes a list of groups of ids to stdout. Ungrouped articles are left out.

Given {"stories": [{id, text}], "papers": [{id, title, text}]} instead, it
writes {story id: [paper ids]}. Stories without a good match are left out.
"""
import json
import sys
from datetime import datetime

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

# Tuned on 313 live articles from 23 feeds (December 2026): below this, pairs
# usually share a subject but not an event.
THRESHOLD = 0.30
# Headlines alone are weak evidence, but must have something in common.
MIN_TITLE_SIMILARITY = 0.15
# One outlet rarely covers an event twice; its articles just sound alike.
SAME_SOURCE_THRESHOLD = 0.60
MAX_DAYS_APART = 3
LEAD_LENGTH = 1500
# News and abstracts share little wording, so even good matches score low.
PAPER_THRESHOLD = 0.125
MAX_PAPERS = 3


def similarity(documents):
    vectorizer = TfidfVectorizer(stop_words="english", sublinear_tf=True)
    return cosine_similarity(vectorizer.fit_transform(documents))


def group_articles(items):
    if len(items) < 2:
        return []

    titles = [item.get("title") or "" for item in items]
    leads = [
        f"{title} {title} {(item.get('text') or '')[:LEAD_LENGTH]}"
        for title, item in zip(titles, items)
    ]

    try:
        title_scores = similarity(titles)
        scores = similarity(leads)
    except ValueError:  # Nothing but stop words.
        return []

    dates = [
        datetime.fromisoformat(item["publishedAt"].replace("Z", "+00:00"))
        for item in items
    ]

    def days_apart(a, b):
        return abs((dates[a] - dates[b]).total_seconds()) / 86400

    def same_event(a, b):
        if days_apart(a, b) > MAX_DAYS_APART:
            return False
        if items[a]["source"] == items[b]["source"]:
            return scores[a, b] >= SAME_SOURCE_THRESHOLD
        # Two companies' own blogs announce different things.
        if items[a].get("official") and items[b].get("official"):
            return False
        return (
            scores[a, b] >= THRESHOLD
            and title_scores[a, b] >= MIN_TITLE_SIMILARITY
        )

    pairs = sorted(
        (
            (float(scores[a, b]), a, b)
            for a in range(len(items))
            for b in range(a)
            if same_event(a, b)
        ),
        reverse=True,
    )

    # Merge the best pairs first. The average keeps loosely related articles
    # from being chained into one big story.
    group_of = {index: [index] for index in range(len(items))}
    for _, a, b in pairs:
        left, right = group_of[a], group_of[b]
        if left is right:
            continue
        links = [(x, y) for x in left for y in right]
        average = sum(scores[x, y] for x, y in links) / len(links)
        if average < THRESHOLD or any(
            days_apart(x, y) > MAX_DAYS_APART for x, y in links
        ):
            continue
        merged = left + right
        for index in merged:
            group_of[index] = merged

    groups = {id(group): group for group in group_of.values() if len(group) > 1}
    return [[items[index]["id"] for index in group] for group in groups.values()]


def relate_papers(stories, papers):
    if not stories or not papers:
        return {}

    news = [story["text"] for story in stories]
    abstracts = [
        f"{paper['title']} {paper['title']} {paper['text']}" for paper in papers
    ]
    # Words found in a single text, or in very many, say nothing about a match.
    vectorizer = TfidfVectorizer(
        stop_words="english",
        sublinear_tf=True,
        ngram_range=(1, 2),
        min_df=2,
        max_df=0.2,
    )
    try:
        vectorizer.fit(abstracts + news)
    except ValueError:  # Too few texts to compare.
        return {}

    scores = cosine_similarity(
        vectorizer.transform(news), vectorizer.transform(abstracts)
    )
    related = {}
    for story, row in zip(stories, scores):
        best = [
            index
            for index in row.argsort()[::-1][:MAX_PAPERS]
            if row[index] >= PAPER_THRESHOLD
        ]
        if best:
            related[story["id"]] = [papers[index]["id"] for index in best]
    return related


if __name__ == "__main__":
    data = json.load(sys.stdin)
    if "stories" in data:
        result = relate_papers(data["stories"], data["papers"])
    else:
        result = group_articles(data["items"])
    json.dump(result, sys.stdout)
