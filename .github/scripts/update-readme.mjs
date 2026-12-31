import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const README_PATH = path.join(ROOT_DIR, 'README.md');
const PROGRESS_PATH = path.join(ROOT_DIR, 'progress.json');
const IS_LOCAL_ONLY = process.argv.includes('--local');

function escapeCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function renderBar(percent) {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  const filled = Math.round(clamped / 10);
  const empty = 10 - filled;
  return `\`${'█'.repeat(filled)}${'░'.repeat(empty)}\` **${clamped}%**`;
}

function replaceSection(content, name, body) {
  const startTag = `<!-- ${name}:START -->`;
  const endTag = `<!-- ${name}:END -->`;
  const startIdx = content.indexOf(startTag);
  const endIdx = content.indexOf(endTag);

  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(`Missing or malformed markers for section "${name}" in README.md`);
  }

  const before = content.slice(0, startIdx + startTag.length);
  const after = content.slice(endIdx);
  return `${before}\n${body.trim()}\n${after}`;
}

function renderProgressSection(progress) {
  const today = new Date().toISOString().slice(0, 10);
  const header = `_Current Focus:_ **${escapeCell(progress.currentFocus)}** · _Goal:_ **${escapeCell(progress.currentGoal)}**`;
  const rows = (progress.tracks ?? []).map((item) => {
    return `| **${escapeCell(item.track)}** | ${escapeCell(item.focus)} | ${renderBar(item.percent)} | ${escapeCell(item.status)} |`;
  });

  return [
    header,
    '',
    '| Track | Focus Area | Progress | Status |',
    '| :--- | :--- | :--- | :--- |',
    ...rows,
    '',
    `<sub>Last updated: ${today}</sub>`,
  ].join('\n');
}

function renderLearningLogSection(progress) {
  const entries = (progress.learningLog ?? []).slice(0, 7);
  if (entries.length === 0) {
    return '_No learning log entries yet. Add entries to `progress.json`._';
  }
  return entries
    .map((entry) => `- **${escapeCell(entry.date)}** — ${escapeCell(entry.note)}`)
    .join('\n');
}

async function fetchRecentRepos(username) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'github-profile-readme-updater',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const url = `https://api.github.com/users/${encodeURIComponent(username)}/repos?sort=pushed&direction=desc&per_page=8&type=owner`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`GitHub API returned ${res.status} ${res.statusText}`);
  }

  const repos = await res.json();
  return repos
    .filter((repo) => !repo.fork && repo.name.toLowerCase() !== username.toLowerCase())
    .slice(0, 5);
}

function renderRecentReposSection(repos) {
  if (repos.length === 0) {
    return '_No public non-fork repositories found yet._';
  }

  const rows = repos.map((repo) => {
    const desc = repo.description ? escapeCell(repo.description) : '_No description_';
    const lang = repo.language ? escapeCell(repo.language) : '—';
    const pushedDate = repo.pushed_at ? repo.pushed_at.slice(0, 10) : '—';
    return `| [${escapeCell(repo.name)}](${repo.html_url}) | ${desc} | ${lang} | ${pushedDate} |`;
  });

  return [
    '| Repository | Description | Language | Last Pushed |',
    '| :--- | :--- | :--- | :--- |',
    ...rows,
  ].join('\n');
}

async function main() {
  const progress = JSON.parse(fs.readFileSync(PROGRESS_PATH, 'utf8'));
  let readme = fs.readFileSync(README_PATH, 'utf8');

  readme = replaceSection(readme, 'PROGRESS', renderProgressSection(progress));
  readme = replaceSection(readme, 'LEARNING_LOG', renderLearningLogSection(progress));

  const username = (process.env.GITHUB_REPOSITORY_OWNER || progress.githubUsername || '').trim();
  const hasRealUsername = username && username !== 'YOUR_GITHUB_USERNAME';

  if (!IS_LOCAL_ONLY && hasRealUsername) {
    try {
      const repos = await fetchRecentRepos(username);
      readme = replaceSection(readme, 'RECENT_REPOS', renderRecentReposSection(repos));
    } catch (error) {
      console.warn(`Skipping RECENT_REPOS update: ${error.message}`);
    }
  } else {
    console.log('Skipping GitHub API fetch (local mode or placeholder username).');
  }

  fs.writeFileSync(README_PATH, readme, 'utf8');
  console.log('README.md updated successfully.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
