<p align="center">
  <img src="./assets/prod/kov-logo.svg" height="64" alt="Kov" />
</p>

<h1 align="center">Kov</h1>

<p align="center">IDE pessoal para trabalhar com agentes de código, com as ferramentas do dia a dia de cada empresa no mesmo lugar.</p>

Kov roda os agentes de código na sua máquina (Claude Code, Codex e outros) e junta numa só
interface as conversas, os repositórios e as ferramentas de cada projeto: requisições HTTP,
bancos de dados, logs, usuários e permissões.

> Kov é um projeto independente. Ele nasceu do código-fonte aberto do T3 Code (licença MIT) e não
> é afiliado, endossado nem mantido pela T3 Tools, Inc. Os nomes e marcas da T3 pertencem à T3
> Tools, Inc. (veja [TRADEMARK.md](./TRADEMARK.md)).

## O que o Kov tem

- **Aba HTTP**: cliente de requisições no painel direito. As requisições saem pelo servidor e as salvas ficam por projeto.
- **Aba Banco**: conexões Postgres por projeto e por ambiente, lista de tabelas, editor SQL com sugestões do schema, IA que escreve ou corrige SQL, grade de resultados e exportação para Excel. Somente leitura por padrão; cada conexão pode liberar escrita.
- **Ferramentas**: uma página por empresa com APIs, bancos, contrato da API, logs do CloudWatch, usuários do Cognito e a aba Acesso (papéis e permissões).
- **MCP do Kov**: os agentes consultam bancos, APIs e logs do projeto pelas mesmas ferramentas.
- **Contas por projeto**: credenciais de CLI em `.kov/accounts.json`, injetadas nas conversas do projeto, e troca de conta do Claude no meio de uma conversa sem perder contexto.
- **Sidebar por empresa**: projetos agrupados sob a pasta-mãe ou numa seção escolhida, foco na empresa aberta e um chat fixo por agente da empresa.
- **Identidade própria**: nome, ícone (com variações escura, roxa e clara) e temas Kov.

## Dados

- App: `Kov`, bundle `com.rodrigogomesdev.kov`
- Dados: `~/.kov` (conversas, configurações, anexos) e `~/Library/Application Support/kov` (cache do Electron)
- Sem atualização automática: uma versão nova é instalada com `fork/kov.sh install`.

## Gerar e instalar o app (macOS Apple Silicon)

```sh
fork/kov.sh install   # gera o app, instala em /Applications e apaga as sobras do build
fork/kov.sh clean     # apaga sobras de build
```

Se o Kov estiver aberto, a versão nova entra quando você fechar o app (Cmd+Q). Reinstalar não
apaga nada em `~/.kov`.

## Desenvolvimento

```sh
vp i            # instala as dependências
vp run dev      # servidor + web em modo de desenvolvimento
vp run check    # tipos e lint
```

Regras do repositório:

- Traduções: insira só as chaves novas nos `translations/*.json`; não rode `gt generate` solto (ele reformata tudo).
- Não instale o serviço em segundo plano (`t3 service install`): o label do launchd ainda é o mesmo do app de origem.
- A documentação técnica herdada está em [docs/](./docs/README.md).

## Licença

Código sob a [licença MIT](./LICENSE), que mantém o aviso de copyright original.
