/* ProvaQR - Integração visual do criador v6.9.3 à página inicial sem modificar o leitor existente. */
(function () {
  const execute = () => {
    if (document.getElementById('pqr-v6-home')) return;
    const createPanel = document.getElementById('criar');
    if (!createPanel) return;

    const headerPill = document.querySelector('.site-head .pill, .head-meta .pill');
    if (headerPill) headerPill.textContent = 'Criador v6.9.3 · Leitor preservado';

    const nav = document.querySelector('nav.nav');
    if (nav && !document.getElementById('pqr-v6-link')) {
      const link = document.createElement('a');
      link.id = 'pqr-v6-link';
      link.href = './criador-simples.html?v=6.9.3';
      link.textContent = '1 · Criar por arquivo (NOVO)';
      link.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;min-height:42px;padding:10px 17px;background:#087b91;border:2px solid #087b91;color:#fff;font-weight:800;border-radius:9px;text-decoration:none;white-space:normal;text-align:center;';
      nav.prepend(link);
    }
    const oldTab = document.querySelector('button.tab[data-tab="criar"]');
    if (oldTab) oldTab.textContent = 'Criar manualmente (antigo)';

    const card = document.createElement('section');
    card.id = 'pqr-v6-home';
    card.style.cssText = 'box-sizing:border-box;background:#eaf5f8;border:2px solid #087b91;border-radius:14px;padding:21px 24px;margin:0 0 24px;color:#163e4f;';
    card.innerHTML = `
      <div style="font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#086c7b">ProvaQR v6.9.3 · Fluxo com três arquivos</div>
      <h2 style="font-size:23px;margin:7px 0 6px;color:#17364a">Crie versões a partir do DOCX ou PDF</h2>
      <p style="margin:6px 0 16px;font-size:15px;line-height:1.5">Envie a prova, o gabarito respondido e o modelo em branco, informe a quantidade de questões, modelos, alternativas e pontuação. Baixe um arquivo de provas DOCX/PDF e um arquivo de gabaritos DOCX/PDF, em ordem misturada e idêntica. Não precisa digitar questão por questão.</p>
      <a href="./criador-simples.html?v=6.9.3" style="display:inline-block;padding:12px 18px;border-radius:9px;background:#087b91;color:#fff;font-weight:800;text-decoration:none">Começar: enviar DOCX / PDF</a>
      <p style="margin:13px 0 0;font-size:12px">O criador v6.9.3 é experimental. A correção óptica anterior permanece disponível no menu <strong>Corrigir pelo celular</strong>.</p>`;
    createPanel.prepend(card);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', execute);
  else execute();
})();
