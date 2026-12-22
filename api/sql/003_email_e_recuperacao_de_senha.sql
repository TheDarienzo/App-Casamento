-- E-mail por usuário e recuperação de senha por link enviado por e-mail.
--
-- O link leva um código aleatório de uso único; no banco fica só o hash
-- dele (quem ler a tabela não consegue usar o código). Vale por 1 hora.

alter table usuarios add column if not exists email text not null default '';
create unique index if not exists idx_usuarios_email on usuarios (lower(email)) where email <> '';

create table if not exists recuperacoes_senha (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references usuarios(id) on delete cascade,
  token_hash text not null,
  origem text not null default '',
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null,
  usado_em timestamptz
);
create index if not exists idx_recuperacoes_usuario on recuperacoes_senha (usuario_id, criado_em desc);
create index if not exists idx_recuperacoes_origem on recuperacoes_senha (origem, criado_em desc);

create or replace function email_valido(t text) returns boolean
language sql immutable set search_path = public as $$
  select t ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and length(t) <= 120;
$$;

-- criar_conta passa a aceitar o e-mail (opcional, mas é ele que permite
-- recuperar a senha). A versão antiga, de três parâmetros, sai de cena.
drop function if exists criar_conta(text, text, uuid);

create or replace function criar_conta(p_usuario text, p_senha text, p_casal uuid default null, p_email text default '') returns uuid
language plpgsql set search_path = public, extensions as $$
declare
  v_usuario text := lower(trim(p_usuario));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_casal uuid;
begin
  if length(v_usuario) < 3 then raise exception 'usuario_curto'; end if;
  if length(p_senha) < 8 then raise exception 'senha_curta'; end if;
  if v_email <> '' and not email_valido(v_email) then raise exception 'email_invalido'; end if;
  if exists (select 1 from usuarios where usuario = v_usuario) then
    raise exception 'usuario_existe';
  end if;
  if v_email <> '' and exists (select 1 from usuarios where lower(email) = v_email) then
    raise exception 'email_existe';
  end if;

  if p_casal is not null then
    if not exists (select 1 from casamentos where id = p_casal) then
      raise exception 'casal_invalido';
    end if;
    v_casal := p_casal;
  else
    insert into casamentos default values returning id into v_casal;
  end if;

  insert into usuarios (usuario, senha, casal_id, email)
    values (v_usuario, extensions.crypt(p_senha, extensions.gen_salt('bf', 12)), v_casal, v_email);

  return v_casal;
end;
$$;

create or replace function minha_conta(p_usuario text) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('usuario', usuario, 'email', email)
  from usuarios where usuario = lower(trim(p_usuario));
$$;

-- o próprio usuário (com sessão) define ou troca o e-mail de recuperação
create or replace function definir_email(p_usuario text, p_email text) returns jsonb
language plpgsql set search_path = public as $$
declare v_email text := lower(trim(coalesce(p_email, '')));
begin
  if v_email <> '' and not email_valido(v_email) then
    return jsonb_build_object('erro', 'email_invalido');
  end if;
  if v_email <> '' and exists (select 1 from usuarios where lower(email) = v_email and usuario <> lower(trim(p_usuario))) then
    return jsonb_build_object('erro', 'email_existe');
  end if;
  update usuarios set email = v_email where usuario = lower(trim(p_usuario));
  if not found then return jsonb_build_object('erro', 'usuario_invalido'); end if;
  return jsonb_build_object('ok', true, 'email', v_email);
end;
$$;

-- Pede um link de recuperação. Responde "ok" mesmo quando não há conta ou
-- e-mail, para ninguém descobrir quais usuários existem; só devolve o
-- código (para a API mandar o e-mail) quando tudo bate. Limites: 3 pedidos
-- por conta e 10 por origem a cada hora.
create or replace function pedir_recuperacao(p_identificacao text, p_origem text default '') returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  v_ident text := lower(trim(coalesce(p_identificacao, '')));
  u record;
  v_token text;
begin
  delete from recuperacoes_senha where criado_em < now() - interval '2 days';

  if p_origem <> '' and (select count(*) from recuperacoes_senha
      where origem = p_origem and criado_em > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('erro', 'muitas_tentativas');
  end if;

  select id, usuario, email into u from usuarios
   where usuario = v_ident or (email <> '' and lower(email) = v_ident)
   limit 1;
  if u.id is null or u.email = '' then
    return jsonb_build_object('ok', true);
  end if;
  if (select count(*) from recuperacoes_senha
      where usuario_id = u.id and criado_em > now() - interval '1 hour') >= 3 then
    return jsonb_build_object('ok', true);
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into recuperacoes_senha (usuario_id, token_hash, origem, expira_em)
    values (u.id, encode(extensions.digest(v_token, 'sha256'), 'hex'), coalesce(p_origem, ''), now() + interval '1 hour');

  return jsonb_build_object('ok', true, 'usuario', u.usuario, 'email', u.email, 'token', v_token);
end;
$$;

-- Troca a senha com o código do link. Uso único; derruba as sessões antigas.
create or replace function redefinir_senha(p_token text, p_nova text) returns jsonb
language plpgsql set search_path = public, extensions as $$
declare r record;
begin
  if p_token is null or length(p_token) <> 64 then
    return jsonb_build_object('erro', 'token_invalido');
  end if;
  select rs.id, rs.usuario_id, u.usuario into r
    from recuperacoes_senha rs join usuarios u on u.id = rs.usuario_id
   where rs.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
     and rs.usado_em is null and rs.expira_em > now();
  if r.id is null then
    return jsonb_build_object('erro', 'token_invalido');
  end if;
  if length(coalesce(p_nova, '')) < 8 then
    return jsonb_build_object('erro', 'senha_curta');
  end if;

  update usuarios
     set senha = extensions.crypt(p_nova, extensions.gen_salt('bf', 12)),
         tokens_validos_apos = now()
   where id = r.usuario_id;
  update recuperacoes_senha set usado_em = now() where id = r.id;
  -- os outros links ainda abertos da mesma conta também deixam de valer
  update recuperacoes_senha set usado_em = now() where usuario_id = r.usuario_id and usado_em is null;

  return jsonb_build_object('ok', true, 'usuario', r.usuario);
end;
$$;
