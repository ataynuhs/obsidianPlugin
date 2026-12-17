import { Notice, requestUrl } from 'obsidian';
import type ObSyncPlugin from './main';

export class GoogleAuth {
	plugin: ObSyncPlugin;
	private accessToken: string | null = null;
	private accessTokenExpiry: number = 0;

	constructor(plugin: ObSyncPlugin) {
		this.plugin = plugin;
	}

	private getCleanProxyUrl(): string {
		return (this.plugin.settings.proxyUrl || '').trim().replace(/\/+$/, '');
	}

	startAuthFlow() {
		const proxyUrl = this.getCleanProxyUrl();
		if (!proxyUrl) {
			new Notice('Please provide a Proxy URL in settings first.');
			return;
		}

		const vaultName = encodeURIComponent(this.plugin.app.vault.getName());
		const loginUrl = `${proxyUrl}/login?vault=${vaultName}`;
		window.open(loginUrl);
		new Notice('Opened browser for Google Auth. Waiting for response...');
	}

	// This is called by main.ts when the obsidian://obsync-auth URI is triggered
	async handleAuthCallback(refreshToken: string, accessToken: string, expiresIn: number) {
		if (!refreshToken || refreshToken === 'undefined' || refreshToken === 'null' || !accessToken) {
			new Notice('Authentication failed: Missing valid Google tokens.');
			return;
		}
		this.plugin.settings.refreshToken = refreshToken;
		this.accessToken = accessToken;
		this.accessTokenExpiry = Date.now() + (expiresIn * 1000) - 60000;
		await this.plugin.saveSettings();
		
		new Notice('Successfully authenticated with Google Drive!');
		// Optional: Trigger a sync immediately
		// this.plugin.syncEngine.runSync();
	}

	async getValidAccessToken(): Promise<string | null> {
		if (this.accessToken && Date.now() < this.accessTokenExpiry) {
			return this.accessToken;
		}

		const proxyUrl = this.getCleanProxyUrl();
		if (!this.plugin.settings.refreshToken || !proxyUrl) {
			return null;
		}

		// Refresh the token via the proxy
		try {
			const response = await requestUrl({
				url: `${proxyUrl}/refresh`,
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
				},
				body: JSON.stringify({
					refresh_token: this.plugin.settings.refreshToken
				}),
				throw: false
			});

			if (response.status === 200) {
				const data = response.json;
				this.accessToken = data.access_token;
				this.accessTokenExpiry = Date.now() + (data.expires_in * 1000) - 60000;
				return this.accessToken;
			}

			const responseText = response.text || '';
			if (responseText.includes('invalid_grant') || response.status === 400 || response.status === 401) {
				// Only clear stored credentials when Google explicitly rejects the refresh token
				this.plugin.settings.refreshToken = '';
				this.accessToken = null;
				this.accessTokenExpiry = 0;
				await this.plugin.saveSettings();
				new Notice('Google Drive session expired or revoked. Please re-authenticate in ObSync settings.');
			} else {
				new Notice(`Proxy error (${response.status}) refreshing token. Please try again.`);
			}
			return null;
		} catch (e) {
			console.error("Failed to refresh token via proxy", e);
			new Notice('Network error contacting authentication proxy.');
			return null;
		}
	}
}
