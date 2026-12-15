# RG Code — fork pessoal do T3 Code

Fork de [pingdotgg/t3code](https://github.com/pingdotgg/t3code) com recursos próprios.
`origin` = este fork (conta pessoal), `upstream` = T3 Code oficial.

## O que este fork adiciona

- **Aba HTTP**: cliente estilo Insomnia no painel direito. Requisições saem pelo servidor; as salvas ficam por projeto.
- **Aba Banco**: conexões Postgres por projeto, lista de tabelas, editor SQL e grade de resultados. Somente leitura por padrão (cada conexão pode liberar escrita).
- **Identidade própria (RG Code)**: nome, ícone RG (Montserrat ExtraBold, OFL) e logotipo próprios;
  roda ao lado do T3 Code oficial sem compartilhar nada.
  - App: `RG Code`, bundle `com.rodrigogomesdev.rgcode`
  - Dados: `~/.rgcode` (oficial usa `~/.t3`); perfil Electron `rgcode`; item do Chaves "RG Code"
  - Sem atualização automática (o build não grava feed de update).

## Atualizar com o oficial

```sh
git fetch upstream && git checkout main && git merge upstream/main
vp i && vp run check && git push origin main
```

## Gerar o app (macOS Apple Silicon)

```sh
unset GITHUB_REPOSITORY T3CODE_DESKTOP_UPDATE_REPOSITORY
vp run dist:desktop:dmg:arm64 --output-dir ../t3code-builds
xattr -dr com.apple.quarantine "/Applications/T3 Code (Fork).app"   # depois de instalar
```

## Regras para não brigar com o upstream

- Recurso novo em arquivos próprios; nos arquivos do upstream, só a fiação mínima.
- Tabela nova no banco: `CREATE TABLE IF NOT EXISTS` no próprio serviço, **nunca** em `Migrations.ts`
  (um id de migração do fork colidiria com um futuro do upstream).
- Traduções: inserir só as chaves novas nos `translations/*.json`; não rodar `gt generate` solto (reformata tudo).
- Não instalar o serviço em segundo plano (`t3 service install`) pelo fork: o label do launchd é o mesmo do oficial.
