/* --- BASE API CLIENT SERVICE --- */

import { API_BASE } from '../constants.js';
import { userState } from '../state/userState.js';
import { logger } from '../utils/logger.js';

export async function apiRequest(endpoint, method = 'GET', body = null) {
    const url = `${API_BASE}${endpoint}`;

    if (!userState.isLoggedIn()) {
        throw new Error('Authentication required. Please log in to continue.');
    }

    const headers = {
        'Content-Type': 'application/json'
    };
    headers['Authorization'] = `Bearer ${userState.token}`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    const options = {
        method,
        headers,
        signal: controller.signal
    };

    if (body) {
        options.body = JSON.stringify(body);
    }

    logger.debug(`API Request: ${method} ${url}`, body);

    try {
        const response = await fetch(url, options);
        clearTimeout(timeoutId);
        if (!response.ok) {
            const errBody = await response.text();
            throw new Error(`API Error ${response.status}: ${errBody || response.statusText}`);
        }
        return await response.json();
    } catch (err) {
        clearTimeout(timeoutId);
        logger.warn(`API Client Note: ${method} ${url} bypassed (${err.name === 'AbortError' ? 'timeout' : err.message})`);
        throw err;
    }
}
