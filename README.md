# ProvaQR

Ao gerar provas, o criador registra automaticamente o projeto privado. O corretor usa o QR para distinguir a avaliação e o modelo, inclusive quando dois lotes têm um modelo A. O histórico mantém os três projetos mais recentes por conta do professor ou, sem login, por navegador. A retenção de projetos é independente dos resultados. O ZIP inclui `projeto_privado.json` para backup. Use **Restaurar backup (.json)** na correção para recuperar uma avaliação que saiu do histórico.

## Ativar avaliações entre aparelhos

1. No painel do projeto Supabase indicado em [cloud-config.js](cloud-config.js), execute [a migração SQL](supabase/migrations/202612040001_provaqr_projects.sql). A migração cria um armazenamento separado de `provaqr_results`, que continua atendendo às notas.
2. No ProvaQR, abra **Resultados**, entre na conta do professor antes de gerar a atividade e use a mesma conta no outro aparelho. A sincronização exige internet. A chave pública usada no navegador não tem acesso direto à tabela de projetos.
3. Gere uma atividade, abra o corretor no segundo aparelho e leia um cartão. Confirme que o título e o modelo correspondem ao QR. Após quatro gerações, verifique que o primeiro projeto saiu da lista de correção e que as notas anteriores continuam em **Resultados**.

A função autenticada verifica o proprietário e salva e limita o histórico na mesma transação. Se a sessão estiver aberta e o envio falhar, o projeto fica pendente no navegador e o aplicativo tenta enviar de novo ao recuperar a conexão ou voltar à página. Sem login, o histórico fica no navegador em que a geração ocorreu. Projetos criados sem login permanecem no histórico local. Para transferir um deles para a conta, entre e restaure o backup. Se o navegador bloquear o armazenamento ou atingir a cota, use o JSON do ZIP.

`node --test tests/*.test.js` executa os testes automatizados.
