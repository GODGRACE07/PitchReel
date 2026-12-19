export type Capture = {
  url: string;
  title: string;
  image: string;
  description?: string;
};

export type RepositoryVisualAsset = { path: string; url: string; size: number };
export type LiveSiteImage = { url: string; alt: string; width: number; height: number };
export type Project = {
  repoUrl: string;
  siteUrl: string;
  description: string;
  name: string;
  summary: string;
  problem?: string;
  solution?: string;
  audience?: string;
  features: string[];
  technologies?: string[];
  visualAssets?: RepositoryVisualAsset[];
  siteImages?: LiveSiteImage[];
  screenshots: Capture[];
  script: string;
  openingTitle?: string;
  createdAt: number;
  warnings?: string[];
  analysisProvider?: string;
  sourceFilesInspected?: number;
};

export const STORAGE_KEY = 'pitchreel.project.v2';

export function loadProject(): Project | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Project;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.screenshots)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveProject(project: Project): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
  } catch {
    throw new Error('This project is too large for browser storage. Remove one or two screenshots, then save again.');
  }
}
