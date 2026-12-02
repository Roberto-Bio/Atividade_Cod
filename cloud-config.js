/**
 * ProvaQR v5 — Conexão compartilhada entre computador e Android.
 *
 * Configure APENAS estes dois valores da tela Settings > API Keys do Supabase.
 * A chave sb_publishable_* foi projetada para ficar no navegador. A tabela
 * precisa ter RLS ativo (ver supabase_setup.sql).
 *
 * NUNCA cole aqui a chave sb_secret_* ou service_role: elas são confidenciais.
 */
export const CLOUD_SETTINGS = {
  url: 'https://tdadqpqgmwxiyfezxtrj.supabase.co/rest/v1/',
  publishableKey: 'sb_publishable_BgDnL0W0N5YhYWUafmaS_g_sQAJhyfr'
};
