# Widget Raid Bosses (Scriptable)

Widget do iOS (pequeno, médio ou grande) que mostra os chefes de raid atuais do Pokémon GO
(fonte: leekduck.com/raid-bosses), uma linha por nível:
**ovo do nível + ícones dos Pokémon**. Raids Shadow aparecem com um selo roxo "S" no ovo.

## Instalação (uma vez só)

1. No Scriptable, crie um script novo (ex.: "Raid Bosses").
2. Cole o conteúdo de [`loader.js`](loader.js).
3. Adicione um widget do Scriptable (tamanho pequeno) e escolha esse script.

O loader baixa `raid-bosses.js` deste repositório a cada execução, então
**qualquer mudança feita aqui no GitHub chega ao widget sozinha** (o GitHub pode
levar uns 5 minutos para servir a versão nova). Sem internet, usa a última cópia.

## Arquivos

- `loader.js`: o que vai no Scriptable. Não precisa mudar mais.
- `raid-bosses.js`: o widget de fato (leitura da página, layout, cores).

Para ver o log (lista lida, URLs dos ícones), rode o script dentro do app Scriptable.

## Tamanhos

- **Pequeno**: uma linha por nível, ovo + ícones (sem nomes).
- **Médio**: 3 colunas com ovo + ícone + nome.
- **Grande**: 2 colunas com ícones maiores, nomes e horário da atualização.

Rodando dentro do app, o script pergunta qual tamanho mostrar na prévia.
