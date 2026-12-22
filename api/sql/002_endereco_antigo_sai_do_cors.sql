-- O endereço antigo no Cloudflare (casamento.darienzoxd.workers.dev) deixou
-- de servir o app — lá fica só um aviso de "mudamos de endereço". Sai da
-- lista de origens aceitas pela API.
update configuracao
   set valor = array_to_string(array_remove(string_to_array(valor, ','), 'https://casamento.darienzoxd.workers.dev'), ','),
       atualizado_em = now()
 where chave = 'origens_permitidas';
