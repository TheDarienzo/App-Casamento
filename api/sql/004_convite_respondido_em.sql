-- A página do convite passa a mostrar quando a família respondeu, para
-- quem abre o link de novo ver a resposta que já deu. Só acrescenta o
-- campo "respondidoEm" ao que a função já devolvia.
create or replace function convite_convidado(p_codigo text) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'codigo', g.codigo, 'nome', g.nome,
    'pessoas', 1 + g.acompanhantes,
    'confirmado', g.confirmado,
    'respondeu', g.confirmado_em is not null,
    'respondidoEm', g.confirmado_em,
    'pessoasConfirmadas', g.pessoas_confirmadas,
    'recado', g.recado
  )
  from convidados g join convite v on v.casal_id = g.casal_id
  where g.codigo = lower(trim(p_codigo)) and g.apagado_em is null and v.publicado;
$$;
