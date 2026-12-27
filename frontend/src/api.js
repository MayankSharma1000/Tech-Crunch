const API_BASE = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api'
).replace(/\/$/, '');

async function request(path, options = {}) {
  let response;

  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers
      }
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('The server could not be reached. Check your connection and try again.');
  }

  const raw = await response.text();
  let data;

  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = raw;
  }

  if (!response.ok) {
    // Hosts answer with HTML when the API itself is down.
    const error = new Error(
      data?.message || data?.error ||
      'The service is not available right now. Please try again in a moment.'
    );
    error.status = response.status;
    throw error;
  }

  return data;
}

export const api = {
  baseUrl: API_BASE,

  async register(name, email, password) {
    return request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password })
    });
  },

  async login(email, password) {
    return request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
  },

  async getSession() {
    return request('/auth/me');
  },

  async logout() {
    return request('/auth/logout', { method: 'POST' });
  },

  async completeOnboarding(values) {
    return request('/auth/onboarding', {
      method: 'PATCH',
      body: JSON.stringify({
        goal: values.goal || 'student',
        interests: values.topics || [],
        projectDescription: values.project || ''
      })
    });
  },

  async updateProfile(values) {
    return request('/profiles', {
      method: 'POST',
      body: JSON.stringify({
        name: values.name,
        goal: values.goal || 'student',
        interests: values.topics || [],
        projectDescription: values.project || ''
      })
    });
  },

  async getFeed(mode = 'personalized') {
    const common = new URLSearchParams({ limit: '50', mode });

    const [paperResult, newsResult, coveredResult] = await Promise.all([
      request(`/items?${new URLSearchParams({
        ...Object.fromEntries(common),
        type: 'paper'
      })}`),
      request(`/items?${new URLSearchParams({
        ...Object.fromEntries(common),
        type: 'news'
      })}`),
      mode === 'explore' &&
        request(`/items?${new URLSearchParams({ ...Object.fromEntries(common), coverage: 'multiple' })}`)
    ]);

    return {
      papers: paperResult.items || [],
      stories: newsResult.items || [],
      covered: coveredResult?.items || []
    };
  },

  async search({ query, type, page = 1, signal }) {
    const params = new URLSearchParams({ q: query, page: String(page), limit: '10' });
    if (type) params.set('type', type);
    return request(`/items/search?${params}`, { signal });
  },

  async getStory(id, signal) {
    return request(`/stories/${id}`, { signal });
  },

  async getSavedItems() {
    return request('/feedback/saved');
  },

  async getLikedItems() {
    return request('/feedback/liked');
  },

  async getDismissedItems() {
    return request('/feedback/dismissed');
  },

  async sendFeedback(itemId, action) {
    return request('/feedback', {
      method: 'POST',
      body: JSON.stringify({ itemId, action })
    });
  }
};
