# Bloquear o merge quando um teste falha

Só o dono do repositório consegue ligar esta regra. Leva uns três minutos, pelo site do GitHub. Os nomes dos botões podem mudar um pouco.

1. Abra o repositório no GitHub e entre em **Settings**.
2. No menu lateral, em **Code and automation**, abra **Rules** e depois **Rulesets**.
3. Escolha **New ruleset** e **New branch ruleset**.
4. Em **Ruleset name**, escreva `main protegida`. Em **Enforcement status**, escolha **Active**.
5. Em **Target branches**, use **Add target** e escolha **Include default branch**.
6. Marque **Require a pull request before merging**. Deixe as aprovações exigidas em 0, porque você é o único dono.
7. Marque **Require status checks to pass**. Em **Add checks**, digite `testes` e escolha o item com esse nome.
8. Confira se **Block force pushes** está marcado.
9. Escolha **Create**.

Para conferir: abra uma PR com os testes ainda rodando. O botão de merge deve ficar bloqueado até eles passarem.

Para desligar, volte à mesma regra e mude **Enforcement status** para **Disabled**.
