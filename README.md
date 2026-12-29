# FÊNIX — Gestão de Produção

App web (HTML + JavaScript puro) publicado no GitHub Pages, com banco no Supabase (projeto **PROJETOS**, schema **`fenix`**).

Substitui o app AppSheet "PRODUÇÃO - FENIX" e os web apps (Apps Script) CORTE FENIX, ROMANEIO FENIX, Pagamentos Fenix e BI FENIX.

## Módulos
| Menu | O que faz | Perfil |
|---|---|---|
| Painel | Resumo de corte, calandra, facções e pagamentos | todos |
| BI Produção | Produção Externa (aguardando / entregues / faltas e conferência) e Calandra — mesmo BI do antigo BI FENIX | todos |
| 1 - Pedido de Corte | Programa corte (cores × folhas, tamanhos × riscos), confirma, gera sublotes e etiquetas A4 (mesmo modelo do CORTE FENIX) | corte |
| 2 - Lotes de Produção | Seleciona sublotes e envia para facção (gera romaneio) | faccao |
| Calandra | Estoque peça a peça / tecido corrido, iniciar e concluir operações | calandra |
| Gestão de Facção | Envios em aberto, atraso, retorno parcial/total, conferência, ocorrência | faccao |
| Romaneios | Reimpressão e troca de facção do romaneio inteiro ou só de alguns sublotes (os que ainda não têm retorno) | faccao |
| Consertos | Acompanhamento das peças em conserto (sem pagamento separado) | faccao |
| Fechamento Facção | Pagamento dos retornos: (voltou − defeito) × preço do Produto; aviso de variação já paga; "Ignorar esta linha"; estorno | financeiro |
| Vendas de DTF | Pedidos de DTF: valor, custo e lucro automáticos, preço de tabela ou especial (registra quem alterou), totais do mês e Excel. Custo e lucro só para o financeiro | dtf, financeiro |
| Cadastros | Produtos, facções, cores, tamanhos, operadores | cadastros (admin) edita |
| Usuários | Libera contas e define perfis | admin |

**Regras da Fênix:** retorno pode passar do enviado (aparece para o financeiro conferir); o lote fecha marcando "último retorno"; estorno de pagamento só pelo perfil financeiro; auditoria consultada pelo administrador.

**Supervisor**: pode editar e excluir qualquer lançamento (estornar corte, ajustar sublote, editar/excluir operação da calandra, envio, romaneio e retorno, reabrir envio, desfazer conserto, estornar pagamento). As exclusões seguem a ordem do fluxo e ficam registradas na auditoria.

## Primeiro acesso
1. Abra o app e clique em **Criar conta** (e-mail + senha). Confirme pelo e-mail.
2. Entre: como ainda não há administrador, a tela oferece **Tornar-me administrador**.
3. Os demais usuários criam conta e o admin libera em **Usuários**.

## Estrutura
```
index.html          página única
css/app.css         estilos (inclui layout de etiqueta e romaneio)
js/config.js        URL e chave pública do Supabase
js/app.js           login, menu e rotas
js/util.js          utilidades, modal, impressão
js/romaneio.js      impressão do romaneio
js/telas/*.js       uma tela por arquivo
```

As regras de negócio ficam no banco (funções `fenix.*`); o front só chama essas funções e lê as views `v_*`.
