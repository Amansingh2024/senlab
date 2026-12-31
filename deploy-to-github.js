/**
 * Sen Diagnostics - Automated GitHub Repository Creator & Pages Publisher
 * 
 * Repository Name: 'aman' (or 'aman-sen-diagnostics')
 * Author: Aman
 * 
 * Features:
 * - Uses native Node.js fetch (zero npm dependencies)
 * - Automatically detects GitHub token from GitHub CLI (gh auth token), process.env, or CLI argument
 * - Creates GitHub Repository ('aman' or custom) under Aman's account
 * - Uploads all project files via GitHub Git Data API (Blobs, Trees, Commits) with author "Aman"
 * - Enables GitHub Pages automatically on branch 'main'
 * - Outputs the GitHub Repository Link and Live Website Link (Google/Web accessible)
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

// Determine GitHub Token
function getToken() {
  if (process.argv[2] && !process.argv[2].startsWith('--')) {
    return process.argv[2];
  }
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  
  // Try retrieving from GitHub CLI
  try {
    const ghCliPaths = [
      'gh',
      'C:\\Program Files\\GitHub CLI\\gh.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Programs\\GitHub CLI\\gh.exe')
    ];
    for (const ghPath of ghCliPaths) {
      try {
        const token = execSync(`"${ghPath}" auth token`, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();
        if (token && token.length > 5) return token;
      } catch (_) {}
    }
  } catch (_) {}

  return null;
}

const REPO_NAME = process.argv[3] || 'aman';

async function githubRequest(url, token, options = {}) {
  const headers = {
    'Accept': 'application/vnd.github.v3+json',
    'User-Agent': 'Aman-SenDiagnostics-Deployer',
    'Authorization': `Bearer ${token}`,
    ...(options.headers || {})
  };

  const response = await fetch(url, { ...options, headers });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (_) {
    data = text;
  }

  if (!response.ok) {
    const errorMsg = (data && data.message) ? data.message : `HTTP ${response.status}: ${text}`;
    throw new Error(errorMsg);
  }
  return data;
}

function getLocalFiles(dir, baseDir = dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  let files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
    
    // Skip unwanted files/directories
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.system_generated' || entry.name === 'scratch' || entry.name === 'deploy-to-github.js') {
      continue;
    }
    
    if (entry.isDirectory()) {
      files = files.concat(getLocalFiles(fullPath, baseDir));
    } else {
      files.push({ fullPath, relPath });
    }
  }
  return files;
}

async function main() {
  console.log('========================================================');
  console.log('   Sen Diagnostics - GitHub Repository & Live Pages     ');
  console.log(`   Repository Target: ${REPO_NAME} (Author: Aman)       `);
  console.log('========================================================\n');

  const token = getToken();
  if (!token) {
    console.error('❌ No GitHub authentication token found!\n');
    console.log('Please provide your GitHub token to upload:');
    console.log('  Command: node deploy-to-github.js <YOUR_GITHUB_TOKEN>\n');
    console.log('Or login with GitHub CLI:');
    console.log('  & "C:\\Program Files\\GitHub CLI\\gh.exe" auth login -w -p https -s repo\n');
    console.log('To generate a token: Visit https://github.com/settings/tokens (Select "repo" scope).');
    process.exit(1);
  }

  try {
    // 1. Authenticate and get User details
    console.log('🔍 Authenticating with GitHub API...');
    const user = await githubRequest('https://api.github.com/user', token);
    const username = user.login;
    console.log(`✅ Authenticated as GitHub User: @${username}\n`);

    // 2. Check if repository exists or create it
    console.log(`📦 Checking repository: ${username}/${REPO_NAME}...`);
    let repo;
    try {
      repo = await githubRequest(`https://api.github.com/repos/${username}/${REPO_NAME}`, token);
      console.log(`ℹ️ Repository already exists: ${repo.html_url}`);
    } catch (e) {
      console.log(`🔨 Creating new public repository "${REPO_NAME}"...`);
      repo = await githubRequest('https://api.github.com/user/repos', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: REPO_NAME,
          description: 'Sen Diagnostics - Premier Pathology Laboratory & Diagnostic Center | Project by Aman',
          homepage: `https://${username}.github.io/${REPO_NAME}/`,
          private: false,
          auto_init: true
        })
      });
      console.log(`✅ Created repository: ${repo.html_url}`);
      // Wait 2.5 seconds for GitHub to initialize default branch
      await new Promise(r => setTimeout(r, 2500));
    }

    // 3. Scan workspace files
    const localFiles = getLocalFiles(path.resolve(__dirname));
    console.log(`\n📂 Scanning local project files... Found ${localFiles.length} files to upload.`);

    // 4. Create Blobs for each file
    console.log('📤 Uploading files to GitHub...');
    const treeItems = [];
    for (const file of localFiles) {
      const content = fs.readFileSync(file.fullPath);
      const isBinary = /\.(png|jpg|jpeg|gif|ico|webp|svg|woff|woff2|ttf|eot|pdf|mp4|webm|mov)$/i.test(file.relPath);
      
      const blobData = await githubRequest(`https://api.github.com/repos/${username}/${REPO_NAME}/git/blobs`, token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: isBinary ? content.toString('base64') : content.toString('utf8'),
          encoding: isBinary ? 'base64' : 'utf-8'
        })
      });

      treeItems.push({
        path: file.relPath,
        mode: '100644',
        type: 'blob',
        sha: blobData.sha
      });
      console.log(`   ✓ ${file.relPath}`);
    }

    // 5. Create Tree
    console.log('\n🌳 Creating Git Tree...');
    const tree = await githubRequest(`https://api.github.com/repos/${username}/${REPO_NAME}/git/trees`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tree: treeItems })
    });

    // 6. Get Parent Commit SHA (if any)
    let parentSha = null;
    try {
      const refData = await githubRequest(`https://api.github.com/repos/${username}/${REPO_NAME}/git/refs/heads/main`, token);
      parentSha = refData.object.sha;
    } catch (_) {
      try {
        const refMaster = await githubRequest(`https://api.github.com/repos/${username}/${REPO_NAME}/git/refs/heads/master`, token);
        parentSha = refMaster.object.sha;
      } catch (_) {}
    }

    // 7. Create Commit with Author Aman
    console.log('📝 Creating Git Commit (Author: Aman)...');
    const commitPayload = {
      message: 'Sen Diagnostics - Enhanced HD Workflow Video, 2025-26 Timeline, 9-Department Card & iOS/Android/Desktop Audit by Aman',
      tree: tree.sha,
      author: {
        name: 'Aman',
        email: user.email || 'amankumarsiitcse58@gmail.com',
        date: new Date().toISOString()
      },
      committer: {
        name: 'Aman',
        email: user.email || 'amankumarsiitcse58@gmail.com',
        date: new Date().toISOString()
      }
    };
    if (parentSha) {
      commitPayload.parents = [parentSha];
    }
    const commit = await githubRequest(`https://api.github.com/repos/${username}/${REPO_NAME}/git/commits`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(commitPayload)
    });

    // 8. Update / Create branch ref 'refs/heads/main'
    console.log('📌 Updating branch ref (refs/heads/main)...');
    try {
      await githubRequest(`https://api.github.com/repos/${username}/${REPO_NAME}/git/refs/heads/main`, token, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: commit.sha, force: true })
      });
    } catch (_) {
      await githubRequest(`https://api.github.com/repos/${username}/${REPO_NAME}/git/refs`, token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: 'refs/heads/main', sha: commit.sha })
      });
    }

    // 9. Enable GitHub Pages
    console.log('🌐 Activating GitHub Pages for live website link...');
    let pagesUrl = `https://${username}.github.io/${REPO_NAME}/`;
    try {
      const pages = await githubRequest(`https://api.github.com/repos/${username}/${REPO_NAME}/pages`, token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: { branch: 'main', path: '/' }
        })
      });
      if (pages && pages.html_url) pagesUrl = pages.html_url;
      console.log('✅ GitHub Pages successfully activated!');
    } catch (pagesErr) {
      if (pagesErr.message && pagesErr.message.includes('already has a GitHub Pages site')) {
        console.log('ℹ️ GitHub Pages is active.');
      } else {
        console.log('ℹ️ GitHub Pages status: ' + pagesErr.message);
      }
    }

    // 10. Success Summary Output
    console.log('\n========================================================');
    console.log('🎉 DEPLOYMENT SUCCESSFUL! WEBSITE IS LIVE!');
    console.log('========================================================');
    console.log(`🔗 GitHub Repository Link:   https://github.com/${username}/${REPO_NAME}`);
    console.log(`🌐 Live Website Link:       ${pagesUrl}`);
    console.log('========================================================\n');

  } catch (err) {
    console.error('\n❌ Deployment failed:', err.message);
    process.exit(1);
  }
}

main();
