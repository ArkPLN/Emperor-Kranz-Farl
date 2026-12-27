(async () => {
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const card = (id) => document.querySelector(`#faction-list .faction[data-id="${id}"]`);
  const detail = () => card('reikland').querySelector('.faction__detail');
  document.querySelector('#advance').click();
  await wait(700);
  const closed = { style: detail().style.maxHeight, height: Math.round(detail().getBoundingClientRect().height) };
  card('reikland').querySelector('.faction__head').click();
  await wait(30);
  const opening = { style: detail().style.maxHeight, scroll: detail().scrollHeight, height: Math.round(detail().getBoundingClientRect().height) };
  await wait(500);
  const opened = { style: detail().style.maxHeight, height: Math.round(detail().getBoundingClientRect().height) };
  card('reikland').querySelector('.faction__head').click();
  await wait(30);
  const closing = { style: detail().style.maxHeight, height: Math.round(detail().getBoundingClientRect().height) };
  await wait(500);
  const closedAgain = { style: detail().style.maxHeight, height: Math.round(detail().getBoundingClientRect().height) };
  // 展开后推进，保留
  card('reikland').querySelector('.faction__head').click();
  await wait(500);
  document.querySelector('#advance').click();
  await wait(600);
  const preserved = { open: card('reikland').classList.contains('is-open'), style: detail().style.maxHeight, height: Math.round(detail().getBoundingClientRect().height) };
  return { closed, opening, opened, closing, closedAgain, preserved };
})()
