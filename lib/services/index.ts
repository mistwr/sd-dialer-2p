import { createClient } from '@/lib/supabase/client'
import type { Company, Usuario, Campanha, Lead, CallHistory, FollowUp, CompanyTrainingMaterial } from '@/lib/types'

// -------------------------------------------------------
// COMPANIES
// -------------------------------------------------------
export const companyService = {
  async getAll() {
    const sb = createClient()
    const { data, error } = await sb.from('companies').select('*').order('name')
    if (error) throw error
    return (data ?? []) as Company[]
  },
  async create(payload: Partial<Company>) {
    const sb = createClient()
    const { data, error } = await sb.from('companies').insert(payload).select().single()
    if (error) throw error
    return data as Company
  },
  async update(id: string, payload: Partial<Company>) {
    const sb = createClient()
    const { data, error } = await sb.from('companies').update(payload).eq('id', id).select().single()
    if (error) throw error
    return data as Company
  },
  async delete(id: string) {
    const sb = createClient()
    const { error } = await sb.from('companies').delete().eq('id', id)
    if (error) throw error
  },
}

// -------------------------------------------------------
// USUARIOS (Partners)
// -------------------------------------------------------
export const usuarioService = {
  async getAll() {
    const sb = createClient()
    const { data, error } = await sb
      .from('usuarios')
      .select('*')
      .order('full_name')
    if (error) throw error
    return (data ?? []) as Usuario[]
  },
  async getByCompany(companyId: string) {
    const sb = createClient()
    const { data, error } = await sb
      .from('usuarios')
      .select('*')
      .eq('company_id', companyId)
      .order('full_name')
    if (error) throw error
    return (data ?? []) as Usuario[]
  },
  async update(id: string, payload: Partial<Usuario>) {
    const sb = createClient()
    const { data, error } = await sb.from('usuarios').update(payload).eq('id', id).select().single()
    if (error) throw error
    return data as Usuario
  },
}

// -------------------------------------------------------
// CAMPANHAS
// -------------------------------------------------------
export const campanhaService = {
  async getAll() {
    const sb = createClient()
    const { data, error } = await sb
      .from('campanhas')
      .select('*, usuarios!created_by(full_name)')
      .order('created_at', { ascending: false })
    if (error) throw error
    return (data ?? []) as Campanha[]
  },
  async create(payload: Partial<Campanha>) {
    const sb = createClient()
    const { data, error } = await sb.from('campanhas').insert(payload).select().single()
    if (error) throw error
    return data as Campanha
  },
  async update(id: string, payload: Partial<Campanha>) {
    const sb = createClient()
    const { data, error } = await sb.from('campanhas').update(payload).eq('id', id).select().single()
    if (error) throw error
    return data as Campanha
  },
  async delete(id: string) {
    const sb = createClient()
    const { error } = await sb.from('campanhas').delete().eq('id', id)
    if (error) throw error
  },
}

// -------------------------------------------------------
// LEADS
// -------------------------------------------------------
export const leadService = {
  async getAll(filters?: { campanha_id?: string; status?: string; assigned_to?: string; origem?: string }) {
    const sb = createClient()
    const PAGE = 1000
    let all: Lead[] = []
    let from = 0
    // Supabase/PostgREST caps a single select at ~1000 rows by default.
    // Loop with .range() until a page comes back short, so this always
    // returns every matching row instead of silently truncating at 1000.
    while (true) {
      let q = sb
        .from('leads')
        .select('*, campanhas(id,name), parceiro:assigned_to(id,full_name,avatar_url), etapa:pipeline_etapa_id(id,nome)')
        .order('created_at', { ascending: false })
        .range(from, from + PAGE - 1)
      if (filters?.campanha_id) q = q.eq('campanha_id', filters.campanha_id)
      if (filters?.status)      q = q.eq('status', filters.status)
      if (filters?.assigned_to === 'null') q = q.is('assigned_to', null)
      else if (filters?.assigned_to) q = q.eq('assigned_to', filters.assigned_to)
      if (filters?.origem)      q = q.eq('origem', filters.origem)
      const { data, error } = await q
      if (error) throw error
      const page = (data ?? []) as Lead[]
      all = all.concat(page)
      if (page.length < PAGE) break
      from += PAGE
    }
    return all
  },
  async getById(id: string) {
    const sb = createClient()
    const { data, error } = await sb
      .from('leads')
      .select('*, campanhas(id,name), parceiro:assigned_to(id,full_name,avatar_url), etapa:pipeline_etapa_id(id,nome)')
      .eq('id', id)
      .single()
    if (error) throw error
    return data as Lead
  },
  async getAssigned(userId: string, maxTotal = 1000, zona = '', busca = '') {
    const sb = createClient()
    // Filtro de zona feito na base de dados (sobre TODAS as leads do parceiro),
    // para nao depender de a lead estar entre as primeiras 1000 carregadas.
    const zonaLimpa = zona.replace(/[%,()*\\]/g, ' ').replace(/\s+/g, ' ').trim()
    const zonaOr = zonaLimpa.length >= 2
      ? `localidade.ilike.%${zonaLimpa}%,morada.ilike.%${zonaLimpa}%,codigo_postal.ilike.%${zonaLimpa}%`
      : ''
    // Pesquisa livre (nome, telefone, localidade, NIF) tambem na base de dados.
    const buscaLimpa = busca.replace(/[%,()*\\]/g, ' ').replace(/\s+/g, ' ').trim()
    const buscaOr = buscaLimpa.length >= 2
      ? `nome.ilike.%${buscaLimpa}%,telefone.ilike.%${buscaLimpa}%,localidade.ilike.%${buscaLimpa}%,custom_fields->>nif.ilike.%${buscaLimpa}%`
      : ''
    const PAGE = 1000
    // Não descarrega 10k/50k leads de uma vez para o browser. As leads já
    // trabalhadas vêm primeiro e o resto é carregado por blocos a pedido.
    const listFields = 'id,company_id,campanha_id,assigned_to,nome,telefone,email,morada,codigo_postal,localidade,operador,status,origem,priority,custom_fields,created_at,updated_at,campanhas(id,name)'

    let qTrab = sb
      .from('leads')
      .select(listFields)
      .eq('assigned_to', userId)
      .neq('status', 'novo')
    if (zonaOr) qTrab = qTrab.or(zonaOr)
    if (buscaOr) qTrab = qTrab.or(buscaOr)
    const { data: trabalhadas, error: errT } = await qTrab
      .order('priority', { ascending: false })
      .order('created_at', { ascending: true })
      .limit(maxTotal)
    if (errT) throw errT
    let all: Lead[] = (trabalhadas ?? []) as unknown as Lead[]

    // As leads novas aparecem sempre: mesmo quem já tem muitas trabalhadas recebe
    // pelo menos metade do limite em leads novas (antes as trabalhadas enchiam tudo).
    let restante = Math.max(maxTotal - all.length, Math.ceil(maxTotal / 2))
    let from = 0
    while (restante > 0) {
      const take = Math.min(PAGE, restante)
      let qNovas = sb
        .from('leads')
        .select(listFields)
        .eq('assigned_to', userId)
        .eq('status', 'novo')
      if (zonaOr) qNovas = qNovas.or(zonaOr)
      if (buscaOr) qNovas = qNovas.or(buscaOr)
      const { data, error } = await qNovas
        .order('priority', { ascending: false })
        .order('created_at', { ascending: true })
        .range(from, from + take - 1)
      if (error) throw error
      const page = (data ?? []) as unknown as Lead[]
      all = all.concat(page)
      restante -= page.length
      if (page.length < take) break
      from += take
    }
    return all
  },

  async getAssignedStats(userId: string) {
    const sb = createClient()
    const countStatus = async (status?: string) => {
      let q = sb.from('leads').select('id', { count: 'exact', head: true }).eq('assigned_to', userId)
      if (status) q = q.eq('status', status)
      const { count, error } = await q
      if (error) throw error
      return count ?? 0
    }
    const [total, novo, ligar_depois, contactado, vendido, nao_atende] = await Promise.all([
      countStatus(),
      countStatus('novo'),
      countStatus('ligar_depois'),
      countStatus('contactado'),
      countStatus('vendido'),
      countStatus('nao_atende'),
    ])
    return { total, novo, ligar_depois, contactado, vendido, nao_atende }
  },
  async update(id: string, payload: Partial<Lead>) {
    const sb = createClient()
    const { data, error } = await sb.from('leads').update(payload).eq('id', id).select().single()
    if (error) throw error
    return data as Lead
  },
  async bulkInsert(leads: Partial<Lead>[]) {
    const sb = createClient()
    // Blocos maiores + retry com espera: importacoes grandes (100k+) caiam com
    // "Failed to fetch" por uma falha de rede pontual. So pedimos as linhas de
    // volta (.select) quando ha poucas leads, porque so servem para criar follow-ups.
    const CHUNK = leads.length > 2000 ? 1000 : 200
    const wantRows = leads.length <= 2000
    const results: Lead[] = []
    for (let i = 0; i < leads.length; i += CHUNK) {
      const chunk = leads.slice(i, i + CHUNK)
      let lastErr: unknown = null
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          if (wantRows) {
            const { data, error } = await sb.from('leads').insert(chunk).select()
            if (error) throw error
            results.push(...((data ?? []) as Lead[]))
          } else {
            const { error } = await sb.from('leads').insert(chunk)
            if (error) throw error
          }
          lastErr = null
          break
        } catch (e: any) {
          lastErr = e
          // erro de dados (constraint etc.) nao adianta repetir; so falhas de rede
          const msg = String(e?.message ?? '')
          if (!/fetch|network|timeout|load failed/i.test(msg)) throw e
          await new Promise(r => setTimeout(r, 1500 * (attempt + 1)))
        }
      }
      if (lastErr) {
        const msg = (lastErr as any)?.message ?? 'falha de rede'
        throw new Error(`${msg} (importadas ${i} de ${leads.length} antes da falha)`)
      }
    }
    return results
  },
  async assign(leadIds: string[], userId: string, pipelineEtapaId?: string | null) {
    const sb = createClient()
    const CHUNK = 200
    const payload = pipelineEtapaId
      ? { assigned_to: userId, pipeline_etapa_id: pipelineEtapaId }
      : { assigned_to: userId }
    for (let i = 0; i < leadIds.length; i += CHUNK) {
      const chunk = leadIds.slice(i, i + CHUNK)
      const { error } = await sb
        .from('leads')
        .update(payload)
        .in('id', chunk)
      if (error) throw error
    }
  },
  async delete(id: string) {
    const sb = createClient()
    const { error } = await sb.from('leads').delete().eq('id', id)
    if (error) throw error
  },
}

// -------------------------------------------------------
// CALL HISTORY
// -------------------------------------------------------
export const callHistoryService = {
  async create(payload: {
    lead_id: string
    parceiro_id: string
    company_id: string
    result: string
    duration_sec: number
    notes?: string
    ai_summary?: string | null
    ai_sentiment?: string | null
    ai_next_best_action?: string | null
    ai_objections_detected?: string[]
  }) {
    const sb = createClient()
    const { data, error } = await sb.from('call_history').insert(payload).select().single()
    if (error) throw error
    return data as CallHistory
  },
  async getByLead(leadId: string) {
    const sb = createClient()
    const { data, error } = await sb
      .from('call_history')
      .select('*, parceiro:parceiro_id(id,full_name,avatar_url)')
      .eq('lead_id', leadId)
      .order('called_at', { ascending: false })
    if (error) throw error
    return (data ?? []) as CallHistory[]
  },
  async getByParceiro(parceiroId: string) {
    const sb = createClient()
    const { data, error } = await sb
      .from('call_history')
      .select('*, lead:lead_id(id,nome,telefone)')
      .eq('parceiro_id', parceiroId)
      .order('called_at', { ascending: false })
    if (error) throw error
    return (data ?? []) as CallHistory[]
  },
  async getStats(companyId: string, from?: string, to?: string) {
    const sb = createClient()
    let q = sb.from('call_history').select('*').eq('company_id', companyId)
    if (from) q = q.gte('called_at', from)
    if (to)   q = q.lte('called_at', to)
    const { data, error } = await q
    if (error) throw error
    return data ?? []
  },
}

// -------------------------------------------------------
// NOTIFICATIONS
// -------------------------------------------------------
export const notificacaoService = {
  async getByUser(userId: string) {
    const sb = createClient()
    const { data, error } = await sb
      .from('notificacoes')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) throw error
    return (data ?? []) as import('@/lib/types').Notificacao[]
  },
  async markRead(id: string) {
    const sb = createClient()
    const { error } = await sb.from('notificacoes').update({ read: true }).eq('id', id)
    if (error) throw error
  },
  async markAllRead(userId: string) {
    const sb = createClient()
    const { error } = await sb.from('notificacoes').update({ read: true }).eq('user_id', userId).eq('read', false)
    if (error) throw error
  },
  async getUnreadCount(userId: string) {
    const sb = createClient()
    const { count, error } = await sb
      .from('notificacoes')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('read', false)
    if (error) return 0
    return count ?? 0
  },
}

// -------------------------------------------------------
// FOLLOW UPS
// -------------------------------------------------------
// Sincroniza custom_fields.data_proximo_ctt da lead com o estado do follow-up.
// E este campo que a lista "Minhas Leads" le para mostrar o badge 📅 e para
// ordenar/priorizar quem esta agendado para hoje/amanha — sem isto, uma lead
// agendada so pela Agenda (tabela follow_ups) nunca aparecia la.
async function syncLeadScheduledDate(leadId: string, dateStr: string | null) {
  const sb = createClient()
  try {
    const { data: leadRow } = await sb.from('leads').select('custom_fields').eq('id', leadId).single()
    const cf = { ...((leadRow?.custom_fields as Record<string, any>) ?? {}) }
    if (dateStr) cf.data_proximo_ctt = dateStr
    else delete cf.data_proximo_ctt
    await sb.from('leads').update({ custom_fields: cf }).eq('id', leadId)
  } catch { /* nao bloqueia a operacao principal se a lead nao atualizar */ }
}

export const followUpService = {
  async create(payload: Partial<FollowUp>) {
    const sb = createClient()

    // Fecha follow-ups pendentes anteriores desta lead antes de criar um novo,
    // para nao acumular duplicados na Agenda (ex: reagendar varias vezes a
    // mesma lead via "Retomar Chamada" ou "Agendar Follow-up").
    if (payload.lead_id) {
      await sb.from('follow_ups').update({ done: true }).eq('lead_id', payload.lead_id).eq('done', false)
    }

    const { data, error } = await sb.from('follow_ups').insert(payload).select().single()
    if (error) throw error

    if (payload.lead_id && payload.scheduled_at) {
      await syncLeadScheduledDate(payload.lead_id, String(payload.scheduled_at).slice(0, 10))
    }

    return data as FollowUp
  },
  async getUpcoming(userId: string) {
    const sb = createClient()
    // No date filter: return ALL non-done follow-ups (overdue + upcoming)
    // Order ascending so overdue (oldest) appear first
    const { data, error } = await sb
      .from('follow_ups')
      .select('*, lead:lead_id(id,nome,telefone)')
      .eq('parceiro_id', userId)
      .eq('done', false)
      .order('scheduled_at', { ascending: true })
    if (error) throw error
    return (data ?? []) as FollowUp[]
  },
  async markDone(id: string) {
    const sb = createClient()
    const { data: fu } = await sb.from('follow_ups').select('lead_id').eq('id', id).single()
    const { error } = await sb.from('follow_ups').update({ done: true }).eq('id', id)
    if (error) throw error
    if (fu?.lead_id) await syncLeadScheduledDate(fu.lead_id, null)
  },
  async remove(id: string) {
    const sb = createClient()
    const { data: fu } = await sb.from('follow_ups').select('lead_id').eq('id', id).single()
    const { error } = await sb.from('follow_ups').delete().eq('id', id)
    if (error) throw error
    if (fu?.lead_id) await syncLeadScheduledDate(fu.lead_id, null)
  },
}

// -------------------------------------------------------
// CHAT INTERNO
// -------------------------------------------------------
import type { Conversa, Mensagem } from '@/lib/types'

export const chatService = {
  /**
   * Lista as conversas do utilizador, ordenadas pela mais recente,
   * com participantes, última mensagem e contagem de não lidas.
   */
  async getConversas(userId: string): Promise<Conversa[]> {
    const sb = createClient()
    const { data: participacoes, error: pErr } = await sb
      .from('conversa_participantes')
      .select('conversa_id, last_read_at')
      .eq('usuario_id', userId)
    if (pErr) throw pErr
    const conversaIds = (participacoes ?? []).map(p => p.conversa_id)
    if (conversaIds.length === 0) return []

    const { data: conversas, error: cErr } = await sb
      .from('conversas')
      .select('*')
      .in('id', conversaIds)
      .order('updated_at', { ascending: false })
    if (cErr) throw cErr

    const readMap = new Map((participacoes ?? []).map(p => [p.conversa_id, p.last_read_at]))

    const result: Conversa[] = []
    for (const conversa of conversas ?? []) {
      const { data: participantesRaw } = await sb
        .from('conversa_participantes')
        .select('usuario_id, usuarios(id, full_name, avatar_url)')
        .eq('conversa_id', conversa.id)
      const participantes = (participantesRaw ?? [])
        .map(p => (Array.isArray(p.usuarios) ? p.usuarios[0] : p.usuarios) ?? { id: p.usuario_id, full_name: '', avatar_url: null })
        .filter((u): u is Pick<Usuario, 'id' | 'full_name' | 'avatar_url'> => !!u)

      const { data: ultimaMsg } = await sb
        .from('mensagens')
        .select('conteudo, created_at, usuario_id')
        .eq('conversa_id', conversa.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

      const lastRead = readMap.get(conversa.id)
      let naoLidas = 0
      if (lastRead) {
        const { count } = await sb
          .from('mensagens')
          .select('*', { count: 'exact', head: true })
          .eq('conversa_id', conversa.id)
          .gt('created_at', lastRead)
          .neq('usuario_id', userId)
        naoLidas = count ?? 0
      } else {
        const { count } = await sb
          .from('mensagens')
          .select('*', { count: 'exact', head: true })
          .eq('conversa_id', conversa.id)
          .neq('usuario_id', userId)
        naoLidas = count ?? 0
      }

      result.push({ ...conversa, participantes, ultima_mensagem: ultimaMsg ?? null, nao_lidas: naoLidas } as Conversa)
    }
    return result
  },

  /**
   * Obtém (ou cria) a conversa direta 1:1 entre dois utilizadores.
   */
  async getOrCreateDirectConversa(companyId: string, userId: string, otherUserId: string): Promise<Conversa> {
    const sb = createClient()

    // Procurar conversa direta existente com ambos os participantes
    const { data: myConvs } = await sb.from('conversa_participantes').select('conversa_id').eq('usuario_id', userId)
    const myConvIds = (myConvs ?? []).map(c => c.conversa_id)
    if (myConvIds.length > 0) {
      const { data: candidatas } = await sb
        .from('conversas')
        .select('*, conversa_participantes(usuario_id)')
        .in('id', myConvIds)
        .eq('tipo', 'direta')
      const existente = (candidatas ?? []).find(c => {
        const ids = (c.conversa_participantes as { usuario_id: string }[]).map(p => p.usuario_id)
        return ids.length === 2 && ids.includes(otherUserId)
      })
      if (existente) return existente as unknown as Conversa
    }

    const { data: nova, error } = await sb.from('conversas').insert({
      company_id: companyId, tipo: 'direta', created_by: userId,
    }).select().single()
    if (error) throw error

    const { error: partError } = await sb.from('conversa_participantes').insert([
      { conversa_id: nova.id, usuario_id: userId },
      { conversa_id: nova.id, usuario_id: otherUserId },
    ])
    if (partError) throw partError

    return nova as Conversa
  },

  async createGroupConversa(companyId: string, userId: string, nome: string, participantIds: string[]): Promise<Conversa> {
    const sb = createClient()
    const { data: nova, error } = await sb.from('conversas').insert({
      company_id: companyId, tipo: 'grupo', nome, created_by: userId,
    }).select().single()
    if (error) throw error

    const allIds = Array.from(new Set([userId, ...participantIds]))
    const { error: partError } = await sb.from('conversa_participantes')
      .insert(allIds.map(id => ({ conversa_id: nova.id, usuario_id: id })))
    if (partError) throw partError

    return nova as Conversa
  },

  async getMensagens(conversaId: string, limit = 50): Promise<Mensagem[]> {
    const sb = createClient()
    const { data, error } = await sb
      .from('mensagens')
      .select('*, usuario:usuario_id(id, full_name, avatar_url)')
      .eq('conversa_id', conversaId)
      .order('created_at', { ascending: false })
      .limit(limit)
    if (error) throw error
    return ((data ?? []) as Mensagem[]).reverse()
  },

  async sendMensagem(conversaId: string, userId: string, conteudo: string): Promise<Mensagem> {
    const sb = createClient()
    const { data, error } = await sb.from('mensagens').insert({
      conversa_id: conversaId, usuario_id: userId, conteudo,
    }).select('*, usuario:usuario_id(id, full_name, avatar_url)').single()
    if (error) throw error
    return data as Mensagem
  },

  async sendMensagemComAnexo(conversaId: string, userId: string, conteudo: string, file: File): Promise<Mensagem> {
    const sb = createClient()
    const ext = file.name.split('.').pop()
    const path = `${conversaId}/${Date.now()}.${ext}`
    const { error: upErr } = await sb.storage.from('chat-anexos').upload(path, file)
    if (upErr) throw upErr
    const { data, error } = await sb.from('mensagens').insert({
      conversa_id: conversaId, usuario_id: userId, conteudo, anexo_url: path, anexo_nome: file.name,
    }).select('*, usuario:usuario_id(id, full_name, avatar_url)').single()
    if (error) throw error
    return data as Mensagem
  },

  async getAnexoUrl(path: string): Promise<string | null> {
    const sb = createClient()
    const { data } = await sb.storage.from('chat-anexos').createSignedUrl(path, 3600)
    return data?.signedUrl ?? null
  },

  async deleteConversa(conversaId: string) {
    const sb = createClient()
    await sb.from('mensagens').delete().eq('conversa_id', conversaId)
    await sb.from('conversa_participantes').delete().eq('conversa_id', conversaId)
    const { error } = await sb.from('conversas').delete().eq('id', conversaId)
    if (error) throw error
  },

  async markAsRead(conversaId: string, userId: string) {
    const sb = createClient()
    const { error } = await sb.from('conversa_participantes')
      .update({ last_read_at: new Date().toISOString() })
      .eq('conversa_id', conversaId).eq('usuario_id', userId)
    if (error) throw error
  },

  /**
   * Subscreve mensagens novas de uma conversa em tempo real (Supabase Realtime).
   * Devolve a função de unsubscribe.
   */
  subscribeToConversa(conversaId: string, onNewMessage: (msg: Mensagem) => void): () => void {
    const sb = createClient()
    const channel = sb
      .channel(`mensagens:${conversaId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'mensagens', filter: `conversa_id=eq.${conversaId}` },
        async (payload) => {
          const { data } = await sb
            .from('usuarios')
            .select('id, full_name, avatar_url')
            .eq('id', payload.new.usuario_id)
            .single()
          onNewMessage({ ...(payload.new as Mensagem), usuario: data })
        }
      )
      .subscribe()
    return () => { sb.removeChannel(channel) }
  },
}
import type { DoorCapture, DoorCaptureAttachment, LeadTimelineEntry } from '@/lib/types'
import { calculateDoorCaptureScore, scoreParaTemperatura } from '@/lib/utils/calculations'

export const doorCaptureService = {
  async getAll(filters?: {
    company_id?: string
    comercial_id?: string
    campanha_id?: string
    resultado?: string
    distrito?: string
    localidade?: string
    interesse?: string
    from?: string
    to?: string
  }) {
    const sb = createClient()
    let q = sb
      .from('door_captures')
      .select('*, comercial:comercial_id(id,full_name,avatar_url), campanha:campanha_id(id,name), lead:lead_id(id,nome,status)')
      .order('created_at', { ascending: false })
    if (filters?.company_id) q = q.eq('company_id', filters.company_id)
    if (filters?.comercial_id) q = q.eq('comercial_id', filters.comercial_id)
    if (filters?.campanha_id) q = q.eq('campanha_id', filters.campanha_id)
    if (filters?.resultado) q = q.eq('resultado', filters.resultado)
    if (filters?.distrito) q = q.eq('distrito', filters.distrito)
    if (filters?.localidade) q = q.eq('localidade', filters.localidade)
    if (filters?.interesse) q = q.eq('interesse', filters.interesse)
    if (filters?.from) q = q.gte('created_at', filters.from)
    if (filters?.to) q = q.lte('created_at', filters.to)
    const { data, error } = await q
    if (error) throw error
    return (data ?? []) as DoorCapture[]
  },

  async getById(id: string) {
    const sb = createClient()
    const { data, error } = await sb
      .from('door_captures')
      .select('*, comercial:comercial_id(id,full_name,avatar_url), campanha:campanha_id(id,name), lead:lead_id(id,nome,status)')
      .eq('id', id)
      .single()
    if (error) throw error
    return data as DoorCapture
  },

  /**
   * Verifica duplicados por telefone, email ou morada dentro da mesma empresa.
   */
  async findDuplicateLead(companyId: string, telefone: string, email?: string | null, morada?: string | null) {
    const sb = createClient()
    // Query each field with .eq() rather than interpolating user input into
    // PostgREST .or() syntax. Addresses containing commas/parentheses otherwise
    // produce HTTP 400 and prevent the door capture from being saved.
    const checks = [
      { column: 'telefone', value: telefone },
      ...(email ? [{ column: 'email', value: email }] : []),
      ...(morada ? [{ column: 'morada', value: morada }] : []),
    ] as const
    for (const { column, value } of checks) {
      const { data, error } = await sb.from('leads')
        .select('id,nome,telefone,email,morada,status')
        .eq('company_id', companyId)
        .eq(column, value)
        .limit(1)
      if (error) throw error
      if (data?.length) return data[0]
    }
    return null
  },

  /**
   * Cria uma atividade na timeline da lead.
   */
  async addTimelineEntry(entry: Pick<LeadTimelineEntry, 'company_id' | 'lead_id' | 'tipo' | 'descricao' | 'usuario_id'> & { metadata?: Record<string, unknown> }) {
    const sb = createClient()
    const { error } = await sb.from('lead_timeline').insert(entry)
    if (error) throw error
  },

  /**
   * Cria a captação de porta e executa todas as automações:
   * 1. Verifica duplicados (telefone/email/morada)
   * 2. Cria ou atualiza a lead
   * 3. Calcula o Lead Score
   * 4. Regista atividade na timeline
   * 5. Cria tarefa de follow-up se aplicável
   * 6. Notifica o responsável se a lead ficar "quente"
   */
  async createWithAutomation(input: {
    door: Omit<Partial<DoorCapture>, 'lead_id' | 'score' | 'score_motivos' | 'duplicado_de_lead_id'>
    companyId: string
    comercialId: string
    temAnexos?: boolean
  }): Promise<{ doorCapture: DoorCapture; lead: Lead; duplicado: boolean }> {
    const sb = createClient()
    const { door, companyId, comercialId, temAnexos } = input

    // 1. Deduplicação
    const existente = door.telefone
      ? await this.findDuplicateLead(companyId, door.telefone, door.email, door.morada)
      : null

    // 2. Criar ou reutilizar lead
    let lead: Lead
    if (existente) {
      const { data, error } = await sb.from('leads').update({
        nome: door.nome ?? existente.nome,
        email: door.email ?? existente.email,
        morada: door.morada ?? existente.morada,
        codigo_postal: door.codigo_postal ?? undefined,
        localidade: door.localidade ?? undefined,
        consentimento_rgpd: door.consentimento_rgpd ?? undefined,
        data_consentimento: door.data_consentimento ?? undefined,
      }).eq('id', existente.id).select().single()
      if (error) throw error
      lead = data as Lead
    } else {
      const { data, error } = await sb.from('leads').insert({
        company_id: companyId,
        campanha_id: door.campanha_id ?? null,
        assigned_to: comercialId,
        nome: door.nome,
        telefone: door.telefone,
        email: door.email ?? null,
        morada: door.morada ?? null,
        codigo_postal: door.codigo_postal ?? null,
        localidade: door.localidade ?? null,
        operador: door.tc_operador_atual ?? door.en_comercializador_atual ?? null,
        observacoes: door.notas ?? null,
        status: 'novo',
        origem: 'porta',
        consentimento_rgpd: door.consentimento_rgpd ?? false,
        data_consentimento: door.data_consentimento ?? null,
      }).select().single()
      if (error) throw error
      lead = data as Lead
    }

    // 3. Lead Score
    const { score, motivos } = calculateDoorCaptureScore({
      tc_fim_fidelizacao: door.tc_fim_fidelizacao,
      en_fim_contrato: door.en_fim_contrato,
      tc_mensalidade: door.tc_mensalidade,
      en_valor_medio_mensal: door.en_valor_medio_mensal,
      tc_satisfacao: door.tc_satisfacao,
      tc_problemas: door.tc_problemas,
      interesse: door.interesse,
      tc_tem_tv: door.tc_tem_tv,
      tc_tem_internet: door.tc_tem_internet,
      tc_tem_fixo: door.tc_tem_fixo,
      en_tipo: door.en_tipo,
      melhor_horario: door.melhor_horario,
      temAnexos,
    })
    const temperatura = door.temperatura ?? scoreParaTemperatura(score)

    // 4. Criar door_capture
    const { data: doorCapture, error: dcError } = await sb.from('door_captures').insert({
      ...door,
      company_id: companyId,
      comercial_id: comercialId,
      lead_id: lead.id,
      temperatura,
      score,
      score_motivos: motivos,
      duplicado_de_lead_id: existente ? existente.id : null,
    }).select().single()
    if (dcError) throw dcError

    // 5. Timeline
    await this.addTimelineEntry({
      company_id: companyId,
      lead_id: lead.id,
      tipo: 'porta',
      descricao: existente
        ? `Nova abordagem de porta registada (lead já existente) — resultado: ${door.resultado ?? 'n/d'}`
        : `Lead criada por captação de porta — resultado: ${door.resultado ?? 'n/d'}`,
      usuario_id: comercialId,
      metadata: { door_capture_id: doorCapture.id, score, temperatura },
    })

    // 6. Tarefa de follow-up
    if (door.resultado === 'follow_up' && door.data_proximo_contacto) {
      await sb.from('tarefas').insert({
        company_id: companyId,
        lead_id: lead.id,
        responsavel_id: comercialId,
        titulo: `Follow-up: ${door.nome}`,
        descricao: door.proxima_acao ?? 'Follow-up agendado a partir de captação de porta.',
        tipo: 'follow_up',
        data_limite: door.data_proximo_contacto,
      })
    }

    // 7. Notificar responsável se lead ficar quente
    if (temperatura === 'quente') {
      await sb.from('notificacoes').insert({
        user_id: comercialId,
        type: 'nova_lead',
        title: 'Lead quente captada na porta',
        message: `${door.nome} — score ${score}/100. ${motivos[0] ?? ''}`,
        data: { lead_id: lead.id, door_capture_id: doorCapture.id },
      })
    }

    return { doorCapture: doorCapture as DoorCapture, lead, duplicado: !!existente }
  },

  async update(id: string, payload: Partial<DoorCapture>) {
    const sb = createClient()
    const { data, error } = await sb.from('door_captures').update(payload).eq('id', id).select().single()
    if (error) throw error
    return data as DoorCapture
  },

  async addAttachment(payload: Omit<DoorCaptureAttachment, 'id' | 'created_at'>) {
    const sb = createClient()
    const { data, error } = await sb.from('door_capture_attachments').insert(payload).select().single()
    if (error) throw error
    return data as DoorCaptureAttachment
  },

  async getAttachments(doorCaptureId: string) {
    const sb = createClient()
    const { data, error } = await sb
      .from('door_capture_attachments')
      .select('*')
      .eq('door_capture_id', doorCaptureId)
      .order('created_at', { ascending: false })
    if (error) throw error
    return (data ?? []) as DoorCaptureAttachment[]
  },

  async getLeadTimeline(leadId: string) {
    const sb = createClient()
    const { data, error } = await sb
      .from('lead_timeline')
      .select('*, usuario:usuario_id(id,full_name)')
      .eq('lead_id', leadId)
      .order('created_at', { ascending: false })
    if (error) throw error
    return (data ?? []) as LeadTimelineEntry[]
  },

  /**
   * Estatísticas para o Relatório de Porta.
   */
  async getReportStats(filters?: {
    company_id?: string
    comercial_id?: string
    campanha_id?: string
    distrito?: string
    localidade?: string
    from?: string
    to?: string
  }) {
    const captures = await this.getAll(filters)
    const portasAbordadas = captures.length
    const contactosFeitos = captures.filter(c => c.nome && c.telefone).length
    const leadsQuentes = captures.filter(c => c.temperatura === 'quente').length
    const followUps = captures.filter(c => c.resultado === 'follow_up').length
    const comparacoesPedidas = captures.filter(c => c.tc_interesse_comparacao).length
    const vendas = captures.filter(c => c.resultado === 'venda').length
    const taxaConversao = portasAbordadas > 0 ? (vendas / portasAbordadas) * 100 : 0

    const porComercial: Record<string, number> = {}
    const porCampanha: Record<string, number> = {}
    const porRua: Record<string, number> = {}
    const porZona: Record<string, number> = {}
    const motivosRecusa: Record<string, number> = {}
    const porOrigem: Record<string, number> = { telecomunicacoes: 0, energia: 0, ambos: 0 }

    for (const c of captures) {
      const comercialNome = c.comercial?.full_name ?? 'Desconhecido'
      porComercial[comercialNome] = (porComercial[comercialNome] || 0) + 1

      const campanhaNome = c.campanha?.name ?? 'Sem campanha'
      porCampanha[campanhaNome] = (porCampanha[campanhaNome] || 0) + 1

      if (c.morada) porRua[c.morada] = (porRua[c.morada] || 0) + 1
      if (c.localidade) porZona[c.localidade] = (porZona[c.localidade] || 0) + 1

      if (c.resultado === 'sem_interesse' && c.notas) {
        motivosRecusa[c.notas] = (motivosRecusa[c.notas] || 0) + 1
      }

      if (c.interesse) porOrigem[c.interesse] = (porOrigem[c.interesse] || 0) + 1
    }

    return {
      portasAbordadas,
      contactosFeitos,
      leadsCriadas: portasAbordadas,
      leadsQuentes,
      followUps,
      comparacoesPedidas,
      vendas,
      taxaConversao,
      porComercial,
      porCampanha,
      porRua,
      porZona,
      motivosRecusa,
      porOrigem,
    }
  },
}


// -------------------------------------------------------
// FORMAÇÃO POR EMPRESA
// -------------------------------------------------------
export const formacaoService = {
  async getByCompany(companyId: string, includeInactive = false) {
    const sb = createClient()
    let query = sb
      .from('company_training_materials')
      .select('*')
      .eq('company_id', companyId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })

    if (!includeInactive) query = query.eq('is_active', true)

    const { data, error } = await query
    if (error) throw error
    return (data ?? []) as CompanyTrainingMaterial[]
  },

  async create(payload: Partial<CompanyTrainingMaterial>) {
    const sb = createClient()
    const { data, error } = await sb
      .from('company_training_materials')
      .insert(payload)
      .select()
      .single()
    if (error) throw error
    return data as CompanyTrainingMaterial
  },

  async update(id: string, payload: Partial<CompanyTrainingMaterial>) {
    const sb = createClient()
    const { data, error } = await sb
      .from('company_training_materials')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single()
    if (error) throw error
    return data as CompanyTrainingMaterial
  },

  async delete(id: string) {
    const sb = createClient()
    const { error } = await sb.from('company_training_materials').delete().eq('id', id)
    if (error) throw error
  },
}
