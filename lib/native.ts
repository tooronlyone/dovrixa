import { registerPlugin } from '@capacitor/core';
export const SupportApp = registerPlugin<{
  version(): Promise<{ versionCode: number; versionName: string }>;
  openUpdate(options: { url: string }): Promise<void>;
  saveFile(options: { name: string; data?: string; url?: string }): Promise<void>;
}>('SupportApp');
