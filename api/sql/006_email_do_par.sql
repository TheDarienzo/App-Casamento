-- O par cadastra o e-mail de recuperação de quem ainda não tem.
--
-- Caso real (27/12/2026): um dos dois esqueceu a senha e a conta estava
-- sem e-mail, então o "esqueci minha senha" não tinha para onde mandar o
-- link. Só a api alcança o banco, e o e-mail não deve passar pelo chat nem
-- pelo repositório — então quem já está dentro do mesmo casamento pode
-- cadastrar o e-mail do outro, enquanto a conta dele(a) estiver sem e-mail.
-- Trocar um e-mail que já existe continua sendo só do dono da conta.

create or replace function usuarios_sem_email(p_casal uuid) returns text[]
language sql stable set search_path = public as $$
  select coalesce(array_agg(usuario order by criado_em), '{}')
  from usuarios where casal_id = p_casal and email = '';
$$;

create or replace function definir_email_do_par(p_usuario text, p_alvo text, p_email text) returns jsonb
language plpgsql set search_path = public as $$
declare
  v_quem text := lower(trim(coalesce(p_usuario, '')));
  v_alvo text := lower(trim(coalesce(p_alvo, '')));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_casal uuid;
  alvo record;
begin
  if v_email = '' or not email_valido(v_email) then
    return jsonb_build_object('erro', 'email_invalido');
  end if;
  select casal_id into v_casal from usuarios where usuario = v_quem;
  if v_casal is null then return jsonb_build_object('erro', 'usuario_invalido'); end if;
  -- só alguém do mesmo casamento, e nunca a própria conta (para isso há definir_email)
  select id, email into alvo from usuarios where usuario = v_alvo and casal_id = v_casal and usuario <> v_quem;
  if not found then return jsonb_build_object('erro', 'nao_e_do_casal'); end if;
  if alvo.email <> '' then return jsonb_build_object('erro', 'ja_tem_email'); end if;
  if exists (select 1 from usuarios where lower(email) = v_email) then
    return jsonb_build_object('erro', 'email_existe');
  end if;
  update usuarios set email = v_email where id = alvo.id;
  return jsonb_build_object('ok', true, 'usuario', v_alvo, 'email', v_email);
end;
$$;
