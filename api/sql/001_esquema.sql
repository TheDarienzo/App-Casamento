-- Esquema completo do Nosso Casamento, extraído do banco que rodava no
-- Supabase (dezembro/2026) e trazido para o Postgres do Railway.
--
-- Diferenças em relação ao Supabase: não há RLS nem papéis anon/service_role
-- (o banco só é alcançado pela API, pela rede privada do projeto), e o
-- pgcrypto fica num schema "extensions" para as funções continuarem iguais.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------- tabelas ----------

create table if not exists casamentos (
  id uuid primary key default gen_random_uuid(),
  estado jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  noiva text not null default '',
  noivo text not null default '',
  data_casamento text not null default '',
  local text not null default '',
  foto text not null default ''
);

create table if not exists usuarios (
  id uuid primary key default gen_random_uuid(),
  usuario text not null unique,
  senha text not null,
  casal_id uuid not null references casamentos(id) on delete cascade,
  criado_em timestamptz not null default now(),
  tokens_validos_apos timestamptz not null default now()
);

create table if not exists convidados (
  id text primary key,
  casal_id uuid not null references casamentos(id) on delete cascade,
  nome text not null,
  lado text not null check (lado in ('noiva', 'noivo')),
  acompanhantes integer not null default 0 check (acompanhantes >= 0),
  confirmado boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  apagado_em timestamptz,
  codigo text,
  telefone text not null default '',
  confirmado_em timestamptz,
  pessoas_confirmadas integer,
  recado text not null default ''
);
create index if not exists idx_convidados_casal on convidados (casal_id) where apagado_em is null;
create index if not exists idx_convidados_sync on convidados (casal_id, atualizado_em);
create unique index if not exists idx_convidados_codigo on convidados (codigo);

create table if not exists checklist (
  id text primary key,
  casal_id uuid not null references casamentos(id) on delete cascade,
  descricao text not null,
  valor bigint not null default 0,
  resolvido boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  apagado_em timestamptz,
  prazo date
);
create index if not exists idx_checklist_casal on checklist (casal_id) where apagado_em is null;
create index if not exists idx_checklist_sync on checklist (casal_id, atualizado_em);
create index if not exists idx_checklist_prazo on checklist (casal_id, prazo) where apagado_em is null and not resolvido;

create table if not exists padrinhos (
  id text primary key,
  casal_id uuid not null references casamentos(id) on delete cascade,
  padrinho text not null default '',
  madrinha text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  apagado_em timestamptz
);
create index if not exists idx_padrinhos_casal on padrinhos (casal_id) where apagado_em is null;
create index if not exists idx_padrinhos_sync on padrinhos (casal_id, atualizado_em);

create table if not exists fornecedores (
  id text primary key,
  casal_id uuid not null references casamentos(id) on delete cascade,
  nome text not null,
  categoria text not null default '',
  contato text not null default '',
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  apagado_em timestamptz
);
create index if not exists idx_fornecedores_casal on fornecedores (casal_id) where apagado_em is null;
create index if not exists idx_fornecedores_sync on fornecedores (casal_id, atualizado_em);

create table if not exists presentes (
  id text primary key,
  casal_id uuid not null references casamentos(id) on delete cascade,
  nome text not null,
  valor bigint not null default 0,
  link text not null default '',
  status text not null default 'falta' check (status in ('falta', 'comprado', 'ganho')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  apagado_em timestamptz
);
create index if not exists idx_presentes_casal on presentes (casal_id) where apagado_em is null;
create index if not exists idx_presentes_sync on presentes (casal_id, atualizado_em);

create table if not exists notas (
  id text primary key,
  casal_id uuid not null references casamentos(id) on delete cascade,
  texto text not null,
  cor text not null default 'papel',
  autor text not null default '',
  fixada boolean not null default false,
  criado_em timestamptz not null default now(),
  editado_em timestamptz,
  atualizado_em timestamptz not null default now(),
  apagado_em timestamptz
);
create index if not exists idx_notas_casal on notas (casal_id) where apagado_em is null;
create index if not exists idx_notas_sync on notas (casal_id, atualizado_em);

create table if not exists convite (
  casal_id uuid primary key references casamentos(id) on delete cascade,
  slug text not null unique,
  publicado boolean not null default false,
  titulo text not null default '',
  mensagem text not null default '',
  local_nome text not null default '',
  endereco text not null default '',
  mapa_link text not null default '',
  presentes_link text not null default '',
  presentes_texto text not null default '',
  pix_chave text not null default '',
  pix_nome text not null default '',
  traje text not null default '',
  prazo_confirmacao date,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

create table if not exists acessos_convite (
  id bigserial primary key,
  origem text not null default '',
  criado_em timestamptz not null default now()
);
create index if not exists idx_acessos_convite on acessos_convite (origem, criado_em desc);

create table if not exists configuracao (
  chave text primary key,
  valor text not null,
  atualizado_em timestamptz not null default now()
);

create table if not exists tentativas_login (
  id bigserial primary key,
  usuario text not null default '',
  origem text not null default '',
  sucesso boolean not null default false,
  criado_em timestamptz not null default now()
);
create index if not exists idx_tentativas_usuario on tentativas_login (usuario, criado_em desc);
create index if not exists idx_tentativas_origem on tentativas_login (origem, criado_em desc);

create table if not exists historico (
  id bigserial primary key,
  casal_id uuid not null references casamentos(id) on delete cascade,
  estado jsonb not null,
  criado_em timestamptz not null default now()
);
create index if not exists historico_casal_idx on historico (casal_id, criado_em desc);

-- ---------- funções de apoio ----------

create or replace function marcar_atualizacao() returns trigger
language plpgsql set search_path = public as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

create or replace function para_booleano(t text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(lower(t) in ('true', 't', '1', 'sim'), false);
$$;

create or replace function para_data(t text) returns date
language plpgsql immutable set search_path = public as $$
begin
  return nullif(t, '')::date;
exception when others then
  return null;
end;
$$;

create or replace function para_inteiro(t text, padrao bigint) returns bigint
language plpgsql immutable set search_path = public as $$
begin
  return coalesce(nullif(regexp_replace(coalesce(t, ''), '[^0-9-]', '', 'g'), '')::bigint, padrao);
exception when others then
  return padrao;
end;
$$;

create or replace function para_tempo(t text) returns timestamptz
language plpgsql immutable set search_path = public as $$
begin
  return nullif(t, '')::timestamptz;
exception when others then
  return null;
end;
$$;

create or replace function sem_acento(t text) returns text
language sql immutable set search_path = public as $$
  select lower(translate(coalesce(t, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
    'aaaaaeeeeiiiiooooouuuucaaaaaeeeeiiiiooooouuuuc'));
$$;

create or replace function apelido_publico(t text) returns text
language sql immutable set search_path = public as $$
  select nullif(
    trim(both '-' from regexp_replace(
      regexp_replace(sem_acento(t), '[^a-z0-9]+', '-', 'g'),
      '-{2,}', '-', 'g')), '');
$$;

create or replace function foto_valida(t text) returns boolean
language sql immutable set search_path = public as $$
  select t = '' or (
    length(t) <= 400000
    and t ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$'
  );
$$;

create or replace function b64url(p bytea) returns text
language sql immutable set search_path = public as $$
  select rtrim(translate(replace(encode(p, 'base64'), E'\n', ''), '+/', '-_'), '=');
$$;

create or replace function b64url_volta(p text) returns bytea
language sql immutable set search_path = public as $$
  select decode(translate(p, '-_', '+/') || repeat('=', (4 - length(p) % 4) % 4), 'base64');
$$;

create or replace function gerar_codigo_convite() returns text
language sql set search_path = public, extensions as $$
  select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + floor(random() * 31)::int, 1), '')
    from generate_series(1, 6);
$$;

create or replace function preencher_codigo_convite() returns trigger
language plpgsql set search_path = public as $$
declare tentativa integer := 0;
begin
  while new.codigo is null and tentativa < 20 loop
    new.codigo := gerar_codigo_convite();
    if exists (select 1 from convidados where codigo = new.codigo) then
      new.codigo := null;
    end if;
    tentativa := tentativa + 1;
  end loop;
  return new;
end;
$$;

create or replace function registrar_historico() returns trigger
language plpgsql set search_path = public as $$
begin
  if not exists (
    select 1 from historico
    where casal_id = new.id and criado_em > now() - interval '5 minutes'
  ) then
    insert into historico (casal_id, estado) values (new.id, old.estado);
    delete from historico h
    where h.casal_id = new.id
      and h.id not in (
        select id from historico where casal_id = new.id order by criado_em desc limit 60
      );
  end if;
  return new;
end;
$$;

-- ---------- triggers ----------

drop trigger if exists trg_convidados_atualizacao on convidados;
create trigger trg_convidados_atualizacao before update on convidados for each row execute function marcar_atualizacao();
drop trigger if exists trg_convidados_codigo on convidados;
create trigger trg_convidados_codigo before insert on convidados for each row execute function preencher_codigo_convite();
drop trigger if exists trg_checklist_atualizacao on checklist;
create trigger trg_checklist_atualizacao before update on checklist for each row execute function marcar_atualizacao();
drop trigger if exists trg_padrinhos_atualizacao on padrinhos;
create trigger trg_padrinhos_atualizacao before update on padrinhos for each row execute function marcar_atualizacao();
drop trigger if exists trg_fornecedores_atualizacao on fornecedores;
create trigger trg_fornecedores_atualizacao before update on fornecedores for each row execute function marcar_atualizacao();
drop trigger if exists trg_presentes_atualizacao on presentes;
create trigger trg_presentes_atualizacao before update on presentes for each row execute function marcar_atualizacao();
drop trigger if exists trg_notas_atualizacao on notas;
create trigger trg_notas_atualizacao before update on notas for each row execute function marcar_atualizacao();
drop trigger if exists trg_convite_atualizacao on convite;
create trigger trg_convite_atualizacao before update on convite for each row execute function marcar_atualizacao();
drop trigger if exists tg_registrar_historico on casamentos;
create trigger tg_registrar_historico before update on casamentos for each row
  when (old.estado is distinct from new.estado) execute function registrar_historico();

-- ---------- sessão e login ----------

create or replace function segredo_sessao() returns text
language plpgsql set search_path = public, extensions as $$
declare v text;
begin
  select valor into v from configuracao where chave = 'segredo_sessao';
  if v is null then
    v := encode(extensions.gen_random_bytes(32), 'hex');
    insert into configuracao (chave, valor) values ('segredo_sessao', v)
      on conflict (chave) do update set valor = excluded.valor
      returning valor into v;
  end if;
  return v;
end;
$$;

create or replace function emitir_token(p_casal uuid, p_usuario text) returns text
language plpgsql set search_path = public, extensions as $$
declare
  conteudo text;
  assinatura text;
begin
  conteudo := b64url(convert_to(jsonb_build_object(
    'c', p_casal::text,
    'u', lower(trim(p_usuario)),
    'i', floor(extract(epoch from now()))::bigint,
    'e', floor(extract(epoch from now() + interval '30 days'))::bigint
  )::text, 'utf8'));
  assinatura := b64url(extensions.hmac(conteudo, segredo_sessao(), 'sha256'));
  return conteudo || '.' || assinatura;
end;
$$;

create or replace function validar_token(p_token text) returns jsonb
language plpgsql stable set search_path = public, extensions as $$
declare
  partes text[];
  dados jsonb;
  esperada text;
  agora bigint := floor(extract(epoch from now()))::bigint;
  corte timestamptz;
begin
  if p_token is null or p_token = '' then
    return jsonb_build_object('erro', 'sessao_invalida');
  end if;
  partes := string_to_array(p_token, '.');
  if array_length(partes, 1) <> 2 then
    return jsonb_build_object('erro', 'sessao_invalida');
  end if;

  begin
    esperada := b64url(extensions.hmac(partes[1], segredo_sessao(), 'sha256'));
    if esperada <> partes[2] then
      return jsonb_build_object('erro', 'sessao_invalida');
    end if;
    dados := convert_from(b64url_volta(partes[1]), 'utf8')::jsonb;
  exception when others then
    return jsonb_build_object('erro', 'sessao_invalida');
  end;

  if (dados->>'e')::bigint <= agora then
    return jsonb_build_object('erro', 'sessao_expirada');
  end if;

  -- sessões canceladas ("sair de todos os aparelhos") param de valer aqui
  select tokens_validos_apos into corte from usuarios where usuario = dados->>'u';
  if corte is not null and (dados->>'i')::bigint < floor(extract(epoch from corte))::bigint then
    return jsonb_build_object('erro', 'sessao_expirada');
  end if;

  if not exists (select 1 from casamentos where id = (dados->>'c')::uuid) then
    return jsonb_build_object('erro', 'sessao_invalida');
  end if;

  return jsonb_build_object(
    'casal', dados->>'c',
    'usuario', dados->>'u',
    -- faltando menos de 7 dias, o servidor manda um bilhete novo junto
    'renovar', (dados->>'e')::bigint - agora < 7 * 86400
  );
end;
$$;

create or replace function revogar_sessoes(p_casal uuid) returns void
language sql set search_path = public as $$
  update usuarios set tokens_validos_apos = now() where casal_id = p_casal;
$$;

create or replace function membros_do_casal(p_casal uuid) returns text[]
language sql set search_path = public as $$
  select coalesce(array_agg(usuario order by criado_em), '{}')
  from usuarios where casal_id = p_casal;
$$;

create or replace function registrar_tentativa(p_usuario text, p_origem text, p_sucesso boolean) returns void
language plpgsql set search_path = public as $$
begin
  insert into tentativas_login (usuario, origem, sucesso)
    values (lower(trim(p_usuario)), coalesce(p_origem, ''), p_sucesso);
  -- acertou: zera o histórico de erros daquele usuário
  if p_sucesso then
    delete from tentativas_login
     where usuario = lower(trim(p_usuario)) and not sucesso;
  end if;
  -- limpeza do que já não interessa
  delete from tentativas_login where criado_em < now() - interval '2 days';
end;
$$;

create or replace function bloqueio_login(p_usuario text, p_origem text) returns integer
language sql stable set search_path = public as $$
  with janela as (select now() - interval '15 minutes' as desde),
  por_usuario as (
    select max(criado_em) as ultima, count(*) as erros
      from tentativas_login, janela
     where usuario = lower(trim(p_usuario)) and not sucesso and criado_em > janela.desde
  ),
  por_origem as (
    select max(criado_em) as ultima, count(*) as erros
      from tentativas_login, janela
     where origem = p_origem and p_origem <> '' and not sucesso and criado_em > janela.desde
  )
  select greatest(
    coalesce((select ceil(extract(epoch from (ultima + interval '15 minutes' - now())))::int
                from por_usuario where erros >= 5), 0),
    coalesce((select ceil(extract(epoch from (ultima + interval '15 minutes' - now())))::int
                from por_origem where erros >= 20), 0),
    0);
$$;

create or replace function login_usuario(p_usuario text, p_senha text, p_origem text default '') returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  v_usuario text := lower(trim(p_usuario));
  v_espera integer;
  v_casal uuid;
  v_hash text;
begin
  v_espera := bloqueio_login(v_usuario, p_origem);
  if v_espera > 0 then
    return jsonb_build_object('erro', 'muitas_tentativas', 'espera', v_espera);
  end if;

  select casal_id, senha into v_casal, v_hash from usuarios where usuario = v_usuario;

  if v_casal is null or v_hash <> extensions.crypt(p_senha, v_hash) then
    perform registrar_tentativa(v_usuario, p_origem, false);
    return jsonb_build_object('erro', 'login_invalido');
  end if;

  -- acertou com um hash fraco do formato antigo: reforça agora, sem
  -- pedir nada ao usuário
  if v_hash not like '$2a$1%' and v_hash not like '$2b$1%' then
    update usuarios set senha = extensions.crypt(p_senha, extensions.gen_salt('bf', 12))
     where usuario = v_usuario;
  end if;

  perform registrar_tentativa(v_usuario, p_origem, true);
  return jsonb_build_object(
    'casal', v_casal::text,
    'usuario', v_usuario,
    'token', emitir_token(v_casal, v_usuario)
  );
end;
$$;

create or replace function criar_conta(p_usuario text, p_senha text, p_casal uuid default null) returns uuid
language plpgsql set search_path = public, extensions as $$
declare
  v_usuario text := lower(trim(p_usuario));
  v_casal uuid;
begin
  if length(v_usuario) < 3 then raise exception 'usuario_curto'; end if;
  if length(p_senha) < 8 then raise exception 'senha_curta'; end if;
  if exists (select 1 from usuarios where usuario = v_usuario) then
    raise exception 'usuario_existe';
  end if;

  if p_casal is not null then
    if not exists (select 1 from casamentos where id = p_casal) then
      raise exception 'casal_invalido';
    end if;
    v_casal := p_casal;
  else
    insert into casamentos default values returning id into v_casal;
  end if;

  insert into usuarios (usuario, senha, casal_id)
    values (v_usuario, extensions.crypt(p_senha, extensions.gen_salt('bf', 12)), v_casal);

  return v_casal;
end;
$$;

create or replace function juntar_ao_casal(p_usuario text, p_senha text, p_casal uuid, p_origem text default '') returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  v_usuario text := lower(trim(p_usuario));
  v_espera integer;
  v_hash text;
begin
  v_espera := bloqueio_login(v_usuario, p_origem);
  if v_espera > 0 then
    return jsonb_build_object('erro', 'muitas_tentativas', 'espera', v_espera);
  end if;

  select senha into v_hash from usuarios where usuario = v_usuario;
  if v_hash is null or v_hash <> extensions.crypt(p_senha, v_hash) then
    perform registrar_tentativa(v_usuario, p_origem, false);
    return jsonb_build_object('erro', 'login_invalido');
  end if;
  if not exists (select 1 from casamentos where id = p_casal) then
    return jsonb_build_object('erro', 'casal_invalido');
  end if;

  perform registrar_tentativa(v_usuario, p_origem, true);
  update usuarios set casal_id = p_casal where usuario = v_usuario;
  return jsonb_build_object(
    'casal', p_casal::text,
    'usuario', v_usuario,
    'token', emitir_token(p_casal, v_usuario)
  );
end;
$$;

create or replace function trocar_senha(p_usuario text, p_atual text, p_nova text, p_origem text default '') returns jsonb
language plpgsql set search_path = public, extensions as $$
declare
  v_usuario text := lower(trim(p_usuario));
  v_espera integer;
  v_hash text;
  v_casal uuid;
begin
  v_espera := bloqueio_login(v_usuario, p_origem);
  if v_espera > 0 then
    return jsonb_build_object('erro', 'muitas_tentativas', 'espera', v_espera);
  end if;
  if length(p_nova) < 8 then
    return jsonb_build_object('erro', 'senha_curta');
  end if;

  select senha, casal_id into v_hash, v_casal from usuarios where usuario = v_usuario;
  if v_hash is null or v_hash <> extensions.crypt(p_atual, v_hash) then
    perform registrar_tentativa(v_usuario, p_origem, false);
    return jsonb_build_object('erro', 'login_invalido');
  end if;

  update usuarios
     set senha = extensions.crypt(p_nova, extensions.gen_salt('bf', 12)),
         tokens_validos_apos = now()   -- derruba as sessões antigas
   where usuario = v_usuario;

  perform registrar_tentativa(v_usuario, p_origem, true);
  return jsonb_build_object('ok', true, 'token', emitir_token(v_casal, v_usuario));
end;
$$;

-- ---------- estado do app ----------

create or replace function ler_estado(p_casal uuid) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'atualizado_em', greatest(
      c.atualizado_em,
      coalesce((select max(atualizado_em) from convidados   where casal_id = c.id), c.criado_em),
      coalesce((select max(atualizado_em) from checklist    where casal_id = c.id), c.criado_em),
      coalesce((select max(atualizado_em) from padrinhos    where casal_id = c.id), c.criado_em),
      coalesce((select max(atualizado_em) from fornecedores where casal_id = c.id), c.criado_em),
      coalesce((select max(atualizado_em) from presentes    where casal_id = c.id), c.criado_em),
      coalesce((select max(atualizado_em) from notas        where casal_id = c.id), c.criado_em),
      coalesce((select atualizado_em from convite where casal_id = c.id), c.criado_em)
    ),
    'estado', jsonb_build_object(
      'config', jsonb_build_object(
        'noiva', c.noiva, 'noivo', c.noivo, 'data', c.data_casamento,
        'local', c.local, 'foto', c.foto
      ),
      'convite', coalesce((
        select jsonb_build_object(
          'slug', v.slug, 'publicado', v.publicado,
          'titulo', v.titulo, 'mensagem', v.mensagem,
          'localNome', v.local_nome, 'endereco', v.endereco, 'mapaLink', v.mapa_link,
          'presentesLink', v.presentes_link, 'presentesTexto', v.presentes_texto,
          'pixChave', v.pix_chave, 'pixNome', v.pix_nome,
          'traje', v.traje,
          'prazo', coalesce(to_char(v.prazo_confirmacao, 'YYYY-MM-DD'), '')
        ) from convite v where v.casal_id = c.id), '{}'::jsonb),
      'convidados', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id, 'nome', nome, 'lado', lado,
          'acompanhantes', acompanhantes, 'confirmado', confirmado,
          'codigo', coalesce(codigo, ''), 'telefone', telefone,
          'respondeu', confirmado_em is not null,
          'pessoasConfirmadas', coalesce(pessoas_confirmadas, 0),
          'recado', recado
        ) order by criado_em)
        from convidados where casal_id = c.id and apagado_em is null), '[]'::jsonb),
      'itens', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id, 'descricao', descricao, 'valor', valor, 'resolvido', resolvido,
          'prazo', coalesce(to_char(prazo, 'YYYY-MM-DD'), '')
        ) order by criado_em)
        from checklist where casal_id = c.id and apagado_em is null), '[]'::jsonb),
      'padrinhos', coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'padrinho', padrinho, 'madrinha', madrinha) order by criado_em)
        from padrinhos where casal_id = c.id and apagado_em is null), '[]'::jsonb),
      'fornecedores', coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'categoria', categoria, 'contato', contato) order by criado_em)
        from fornecedores where casal_id = c.id and apagado_em is null), '[]'::jsonb),
      'presentes', coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'valor', valor, 'link', link, 'status', status) order by criado_em)
        from presentes where casal_id = c.id and apagado_em is null), '[]'::jsonb),
      'notas', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', id, 'texto', texto, 'cor', cor, 'autor', autor, 'fixada', fixada,
          'criadoEm', to_char(criado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'editadoEm', coalesce(to_char(editado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), '')
        ) order by criado_em desc)
        from notas where casal_id = c.id and apagado_em is null), '[]'::jsonb),
      'apagados', coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'em', em) order by em desc)
        from (
          select id, to_char(apagado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as em
            from convidados   where casal_id = c.id and apagado_em is not null
          union all select id, to_char(apagado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            from checklist    where casal_id = c.id and apagado_em is not null
          union all select id, to_char(apagado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            from padrinhos    where casal_id = c.id and apagado_em is not null
          union all select id, to_char(apagado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            from fornecedores where casal_id = c.id and apagado_em is not null
          union all select id, to_char(apagado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            from presentes    where casal_id = c.id and apagado_em is not null
          union all select id, to_char(apagado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
            from notas        where casal_id = c.id and apagado_em is not null
          order by 2 desc limit 300
        ) apagados), '[]'::jsonb)
    )
  )
  from casamentos c where c.id = p_casal;
$$;

create or replace function salvar_estado(p_casal uuid, p_estado jsonb) returns jsonb
language plpgsql set search_path = public as $$
declare existe boolean; t text; v_foto text; v jsonb; v_slug text;
begin
  select true into existe from casamentos where id = p_casal;
  if not found then raise exception 'casal_invalido'; end if;

  if p_estado ? 'config' then
    v_foto := p_estado #>> '{config,foto}';
    update casamentos set
      noiva = left(coalesce(p_estado #>> '{config,noiva}', noiva), 40),
      noivo = left(coalesce(p_estado #>> '{config,noivo}', noivo), 40),
      data_casamento = left(coalesce(p_estado #>> '{config,data}', data_casamento), 40),
      local = left(coalesce(p_estado #>> '{config,local}', local), 100),
      foto = case when v_foto is null then foto when foto_valida(v_foto) then v_foto else foto end
    where id = p_casal;
  end if;

  if p_estado ? 'convite' then
    begin
      v := p_estado->'convite';
      v_slug := apelido_publico(coalesce(v->>'slug', ''));
      insert into convite (casal_id, slug)
        values (p_casal, coalesce(v_slug, 'casamento-' || left(p_casal::text, 8)))
        on conflict (casal_id) do nothing;
      update convite set
        slug = coalesce(v_slug, slug),
        publicado = coalesce(para_booleano(v->>'publicado'), publicado),
        titulo = left(coalesce(v->>'titulo', titulo), 80),
        mensagem = left(coalesce(v->>'mensagem', mensagem), 600),
        local_nome = left(coalesce(v->>'localNome', local_nome), 100),
        endereco = left(coalesce(v->>'endereco', endereco), 200),
        mapa_link = case when coalesce(v->>'mapaLink', '') ~* '^https?://' then left(v->>'mapaLink', 300)
                         when v ? 'mapaLink' then '' else mapa_link end,
        presentes_link = case when coalesce(v->>'presentesLink', '') ~* '^https?://' then left(v->>'presentesLink', 300)
                              when v ? 'presentesLink' then '' else presentes_link end,
        presentes_texto = left(coalesce(v->>'presentesTexto', presentes_texto), 400),
        pix_chave = left(coalesce(v->>'pixChave', pix_chave), 100),
        pix_nome = left(coalesce(v->>'pixNome', pix_nome), 80),
        traje = left(coalesce(v->>'traje', traje), 120),
        prazo_confirmacao = case when v ? 'prazo' then para_data(v->>'prazo') else prazo_confirmacao end
      where casal_id = p_casal;
    exception when unique_violation then null;
    end;
  end if;

  insert into convidados (id, casal_id, nome, lado, acompanhantes, confirmado, telefone)
  select left(j->>'id', 40), p_casal, left(coalesce(j->>'nome', ''), 80),
         case when j->>'lado' = 'noiva' then 'noiva' else 'noivo' end,
         least(greatest(para_inteiro(j->>'acompanhantes', 0), 0), 50),
         para_booleano(j->>'confirmado'), left(coalesce(j->>'telefone', ''), 30)
    from jsonb_array_elements(coalesce(p_estado->'convidados', '[]'::jsonb)) j
   where jsonb_typeof(j) = 'object' and nullif(j->>'id', '') is not null
      on conflict (id) do update set nome = excluded.nome, lado = excluded.lado,
         acompanhantes = excluded.acompanhantes, confirmado = excluded.confirmado,
         telefone = excluded.telefone
       where convidados.casal_id = excluded.casal_id;

  insert into checklist (id, casal_id, descricao, valor, resolvido, prazo)
  select left(j->>'id', 40), p_casal, left(coalesce(j->>'descricao', ''), 120),
         least(greatest(para_inteiro(j->>'valor', 0), 0), 100000000000),
         para_booleano(j->>'resolvido'), para_data(j->>'prazo')
    from jsonb_array_elements(coalesce(p_estado->'itens', '[]'::jsonb)) j
   where jsonb_typeof(j) = 'object' and nullif(j->>'id', '') is not null
      on conflict (id) do update set descricao = excluded.descricao, valor = excluded.valor,
         resolvido = excluded.resolvido, prazo = excluded.prazo
       where checklist.casal_id = excluded.casal_id;

  insert into padrinhos (id, casal_id, padrinho, madrinha)
  select left(j->>'id', 40), p_casal, left(coalesce(j->>'padrinho', ''), 60), left(coalesce(j->>'madrinha', ''), 60)
    from jsonb_array_elements(coalesce(p_estado->'padrinhos', '[]'::jsonb)) j
   where jsonb_typeof(j) = 'object' and nullif(j->>'id', '') is not null
      on conflict (id) do update set padrinho = excluded.padrinho, madrinha = excluded.madrinha
       where padrinhos.casal_id = excluded.casal_id;

  insert into fornecedores (id, casal_id, nome, categoria, contato)
  select left(j->>'id', 40), p_casal, left(coalesce(j->>'nome', ''), 60),
         left(coalesce(j->>'categoria', ''), 40), left(coalesce(j->>'contato', ''), 80)
    from jsonb_array_elements(coalesce(p_estado->'fornecedores', '[]'::jsonb)) j
   where jsonb_typeof(j) = 'object' and nullif(j->>'id', '') is not null
      on conflict (id) do update set nome = excluded.nome, categoria = excluded.categoria, contato = excluded.contato
       where fornecedores.casal_id = excluded.casal_id;

  insert into presentes (id, casal_id, nome, valor, link, status)
  select left(j->>'id', 40), p_casal, left(coalesce(j->>'nome', ''), 80),
         least(greatest(para_inteiro(j->>'valor', 0), 0), 100000000000),
         case when coalesce(j->>'link', '') ~* '^https?://' then left(j->>'link', 300) else '' end,
         case when j->>'status' in ('falta', 'comprado', 'ganho') then j->>'status' else 'falta' end
    from jsonb_array_elements(coalesce(p_estado->'presentes', '[]'::jsonb)) j
   where jsonb_typeof(j) = 'object' and nullif(j->>'id', '') is not null
      on conflict (id) do update set nome = excluded.nome, valor = excluded.valor,
         link = excluded.link, status = excluded.status
       where presentes.casal_id = excluded.casal_id;

  insert into notas (id, casal_id, texto, cor, autor, fixada, criado_em, editado_em)
  select left(j->>'id', 40), p_casal, left(coalesce(j->>'texto', ''), 1000),
         left(coalesce(nullif(j->>'cor', ''), 'papel'), 20), left(coalesce(j->>'autor', ''), 40),
         para_booleano(j->>'fixada'), coalesce(para_tempo(j->>'criadoEm'), now()), para_tempo(j->>'editadoEm')
    from jsonb_array_elements(coalesce(p_estado->'notas', '[]'::jsonb)) j
   where jsonb_typeof(j) = 'object' and nullif(j->>'id', '') is not null
      on conflict (id) do update set texto = excluded.texto, cor = excluded.cor, autor = excluded.autor,
         fixada = excluded.fixada, editado_em = excluded.editado_em
       where notas.casal_id = excluded.casal_id;

  foreach t in array array['convidados','checklist','padrinhos','fornecedores','presentes','notas'] loop
    execute format(
      'update %I d set apagado_em = coalesce(para_tempo(a.j->>%L), now())
         from jsonb_array_elements(coalesce($1->%L, %L::jsonb)) a(j)
        where d.id = a.j->>%L and d.casal_id = $2 and d.apagado_em is null',
      t, 'em', 'apagados', '[]', 'id') using p_estado, p_casal;
  end loop;

  update casamentos set estado = (ler_estado(p_casal))->'estado', atualizado_em = now() where id = p_casal;
  return ler_estado(p_casal);
end;
$$;

-- ---------- página do convite ----------

create or replace function limite_convite(p_origem text) returns boolean
language plpgsql set search_path = public as $$
declare quantas integer;
begin
  delete from acessos_convite where criado_em < now() - interval '1 day';
  select count(*) into quantas from acessos_convite
   where origem = p_origem and p_origem <> '' and criado_em > now() - interval '10 minutes';
  if quantas >= 40 then return false; end if;
  insert into acessos_convite (origem) values (coalesce(p_origem, ''));
  return true;
end;
$$;

create or replace function convite_info(p_slug text) returns jsonb
language sql stable set search_path = public as $$
  select case when not v.publicado then jsonb_build_object('publicado', false)
    else jsonb_build_object(
      'publicado', true,
      'noiva', c.noiva, 'noivo', c.noivo,
      'data', c.data_casamento,
      'foto', c.foto,
      'titulo', v.titulo, 'mensagem', v.mensagem,
      'local', coalesce(nullif(v.local_nome, ''), c.local),
      'endereco', v.endereco, 'mapa', v.mapa_link,
      'presentesLink', v.presentes_link, 'presentesTexto', v.presentes_texto,
      'pixChave', v.pix_chave, 'pixNome', v.pix_nome,
      'traje', v.traje,
      'prazo', coalesce(to_char(v.prazo_confirmacao, 'YYYY-MM-DD'), '')
    ) end
  from convite v join casamentos c on c.id = v.casal_id
  where v.slug = lower(trim(p_slug));
$$;

create or replace function convite_convidado(p_codigo text) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'codigo', g.codigo, 'nome', g.nome,
    'pessoas', 1 + g.acompanhantes,
    'confirmado', g.confirmado,
    'respondeu', g.confirmado_em is not null,
    'pessoasConfirmadas', g.pessoas_confirmadas,
    'recado', g.recado
  )
  from convidados g join convite v on v.casal_id = g.casal_id
  where g.codigo = lower(trim(p_codigo)) and g.apagado_em is null and v.publicado;
$$;

create or replace function convite_buscar(p_slug text, p_termo text, p_origem text default '') returns jsonb
language plpgsql stable set search_path = public as $$
declare termo text := sem_acento(trim(p_termo));
begin
  if length(termo) < 3 then
    return jsonb_build_object('erro', 'termo_curto');
  end if;
  return coalesce((
    select jsonb_agg(x order by x->>'nome')
      from (
        select jsonb_build_object('codigo', g.codigo, 'nome', g.nome, 'pessoas', 1 + g.acompanhantes) as x
          from convidados g
          join convite v on v.casal_id = g.casal_id
         where v.slug = lower(trim(p_slug)) and v.publicado
           and g.apagado_em is null
           and sem_acento(g.nome) like '%' || termo || '%'
         order by g.nome
         limit 8
      ) achados
  ), '[]'::jsonb);
end;
$$;

create or replace function convite_confirmar(p_codigo text, p_vai boolean, p_pessoas integer, p_recado text) returns jsonb
language plpgsql set search_path = public as $$
declare g record;
begin
  select c.* into g from convidados c join convite v on v.casal_id = c.casal_id
   where c.codigo = lower(trim(p_codigo)) and c.apagado_em is null and v.publicado;
  if not found then
    return jsonb_build_object('erro', 'nao_encontrado');
  end if;

  update convidados set
    confirmado = coalesce(p_vai, false),
    -- não deixa confirmar mais gente do que foi convidado
    pessoas_confirmadas = case when p_vai
      then least(greatest(coalesce(p_pessoas, 1), 1), 1 + g.acompanhantes) else 0 end,
    recado = left(coalesce(p_recado, ''), 500),
    confirmado_em = now()
  where id = g.id;

  -- o app dos noivos descobre a novidade por este carimbo
  update casamentos set atualizado_em = now() where id = g.casal_id;

  return jsonb_build_object('ok', true, 'nome', g.nome, 'casal_id', g.casal_id);
end;
$$;

-- ---------- configuração padrão ----------

insert into configuracao (chave, valor) values ('versao_minima_gravacao', '30')
on conflict (chave) do nothing;
