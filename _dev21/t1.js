(async () => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  document.querySelector('#advance').click();
  await wait(800);
  const avg = document.querySelector('#factions-avg');
  const initial = {
    exists: !!avg,
    label: avg?.querySelector('.faction__sat-label')?.textContent,
    tier: avg?.querySelector('.faction__sat-tier')?.textContent,
    segments: avg?.querySelectorAll('.faction__gauge i').length,
    influenceInside: avg?.querySelectorAll('.faction__infl').length,
    cardInfluence: document.querySelectorAll('#faction-list .faction__infl').length,
    scores: { ...window.__game.groups },
    text: avg?.textContent.replace(/\s+/g, ' ').trim(),
  };

  // 收起面板：平均刻度应保留，卡片隐藏
  document.querySelector('.panel--factions .panel__title').click();
  await wait(500);
  const collapsed = {
    fold: Math.round(document.querySelector('#factions-fold').getBoundingClientRect().height),
    avgHeight: Math.round(avg.getBoundingClientRect().height),
    tier: avg.querySelector('.faction__sat-tier')?.textContent,
  };

  // 展开后卡片详情仍正常
  document.querySelector('#factions-toggle').click();
  await wait(500);
  const card = document.querySelector('#faction-list .faction[data-id="reikland"]');
  card.querySelector('.faction__head').click();
  await wait(450);
  const cardOpen = {
    open: card.classList.contains('is-open'),
    detailHeight: Math.round(card.querySelector('.faction__detail').getBoundingClientRect().height),
  };

  return { initial, collapsed, cardOpen };
})()
