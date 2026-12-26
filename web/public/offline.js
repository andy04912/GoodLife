// 每三秒試一次，連得上就回到遊戲；手機的「恢復連線」通知不一定會來，不能只靠它
const retry = () => fetch('/api/health', { cache: 'no-store' }).then((r) => { if (r.ok) location.replace('/'); }, () => {});
addEventListener('online', retry);
setInterval(retry, 3000);
