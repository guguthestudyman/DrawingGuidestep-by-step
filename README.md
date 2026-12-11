# Traço a Traço

Webapp HTML5 responsivo para criar guias de desenho sequenciais. O projeto usa Node.js 20+ sem dependências npm: frontend estático, backend HTTP pequeno, sessões em memória e comparação de pixels no navegador.

## Usar localmente

1. Instale Node.js 20 ou superior.
2. Execute `npm start` e abra `http://127.0.0.1:3000`.
3. Envie uma imagem JPG, PNG ou WEBP (máximo 10 MB), escolha de 3 a 10 etapas e informe as duas chaves nos campos do app.
4. Clique em **Guardar chaves nesta sessão** e então gere o guia.

As chaves Flux e do provedor de visão são enviadas ao backend para autenticar as chamadas, mas não são devolvidas ao navegador, gravadas em disco ou incluídas nos arquivos servidos. O backend as mantém apenas em memória, associadas a um cookie `HttpOnly`, `SameSite=Strict`, por até 30 minutos sem atividade. O botão **Esquecer** remove a sessão imediatamente; reiniciar o servidor também apaga todas as sessões.

## Publicar no Render

O arquivo `render.yaml` descreve um serviço Node público com health check, HTTPS do Render e uma única instância gratuita. Para publicar:

1. Envie este branch ao GitHub (ou integre as alterações no branch que será publicado).
2. No Render, crie um **Blueprint** conectado ao repositório e selecione o branch que contém este `render.yaml`.
3. Revise e aplique o Blueprint. O Render fornecerá um URL público `onrender.com`; o endpoint `/api/health` confirma a disponibilidade.

A versão pública atual está em https://traco-a-traco.onrender.com. O Blueprint foi conectado pela URL pública do repositório; sincronizações de novas alterações são manuais no Render. O plano gratuito pode suspender a instância após inatividade. As sessões ficam na memória do processo, portanto reiniciar ou substituir a instância desconecta visitantes.

## Instalar no celular

Em Android, abra o site no Chrome e use **Instalar app** quando o navegador oferecer essa opção; também há um botão **Instalar app** no cabeçalho quando o Chrome liberar a instalação. Se o navegador não oferecer a instalação, use o menu **⋮ > Adicionar à tela inicial** para criar um atalho. O app shell pode abrir sem conexão depois de carregado, mas chamadas de IA e geração de imagens exigem internet.

**Modo público por visitante:** não configure `BFL_API_KEY`, `OPENAI_API_KEY` nem `GEMINI_API_KEY` como segredos compartilhados do Render. Cada visitante deve inserir as próprias chaves; assim, os créditos são cobrados das contas correspondentes. Cada sessão pode selecionar OpenAI ou Gemini e a opção fica na memória junto às chaves por até 30 minutos sem atividade. OpenAI usa `OPENAI_BASE_URL` e `OPENAI_VISION_MODEL` (padrões `https://api.openai.com/v1` e `gpt-4.1-mini`); Gemini usa a API OpenAI-compatible do Google AI Studio, com `GEMINI_BASE_URL` e `GEMINI_VISION_MODEL` configuráveis (padrões `https://generativelanguage.googleapis.com/v1beta/openai` e `gemini-4-hydrogen`). Respostas HTTP 503 do Gemini recebem até duas novas tentativas com espera progressiva. No campo Gemini, use uma chave da Gemini API do AI Studio; uma chave da Cloud Vision API para OCR não é compatível. As chaves nunca são solicitadas ou compartilhadas por chat. O serviço limita a duas gerações simultâneas por instância.

## Fluxo e limitações dos modelos

1. Uma API multimodal compatível com Chat Completions analisa a imagem e retorna exatamente N etapas em JSON. **A API Flux/BFL gera e edita imagens; não substitui essa análise estruturada**, portanto também é necessária uma conta/chave de provedor de visão.
2. O servidor usa `POST https://api.bfl.ai/v1/flux-2-pro` para criar o desenho âncora e acompanha cada tarefa pela `polling_url` retornada pela BFL.
3. Na primeira etapa, Flux recebe somente o âncora. Nas próximas, recebe a imagem gerada anterior e o âncora como referência adicional.
4. O navegador dilata os traços anteriores por 4 px e compara os pixels: linhas coincidentes ficam pretas, novas ficam `#E53935` e o fundo fica branco.

Modelos generativos não garantem preservação perfeita dos pixels ou exclusividade dos traços; a comparação marca diferenças visuais aproximadas. Cada guia custa uma tarefa para o âncora mais N tarefas de edição Flux, além da chamada ao provedor de visão. Imagens não são salvas em disco.

## Testes

```powershell
npm test
```
