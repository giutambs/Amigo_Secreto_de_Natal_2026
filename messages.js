// Mensagens prontas para o WhatsApp. Cada mensagem cita SÓ a própria pessoa.
import { formatLongDate, priceRange } from './ui.js';

export function personLink(gid, token, base = location.origin + location.pathname) {
  return `${base}?g=${encodeURIComponent(gid)}&t=${encodeURIComponent(token)}`;
}

// Qual mensagem faz sentido agora para esta pessoa.
export function messageKind(group, member, wishCount) {
  if (group.status === 'drawn') return 'drawn';
  if (member.firstOpenedAt && wishCount === 0) return 'wishlist';
  return 'invite';
}

export function buildMessage(kind, group, member, link) {
  const when = formatLongDate(group.date);
  const range = priceRange(group);
  if (kind === 'drawn') {
    return [
      `${member.name}, o sorteio do *${group.name}* já saiu! 🎉`,
      '',
      'Abra o seu link e toque em *Descobrir quem eu tirei*:',
      link,
      '',
      `A troca será em ${when}, com presentes de ${range}.`,
      'É segredo, não conte para ninguém! 🤫',
    ].join('\n');
  }
  if (kind === 'wishlist') {
    return [
      `Oi, ${member.name}! 🎄`,
      `Que tal montar a sua lista de desejos para o *${group.name}*?`,
      'Assim fica mais fácil para quem tirar você. Pode ser presente ou passeio. 😊',
      '',
      'É só abrir o seu link:',
      link,
    ].join('\n');
  }
  return [
    `Olá, ${member.name}! 🎄`,
    `Você está no *${group.name}*.`,
    `A troca de presentes será em ${when}, com presentes de ${range}.`,
    '',
    'Este é o seu link pessoal (não mande para ninguém):',
    link,
    '',
    'Abra o link para montar a sua lista de desejos. Depois do sorteio, é só abrir o mesmo link para descobrir quem você tirou. 🎁',
  ].join('\n');
}

export const MESSAGE_LABEL = {
  invite: 'Convite',
  wishlist: 'Lembrete da lista',
  drawn: 'O sorteio saiu',
};

export const whatsappUrl = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
