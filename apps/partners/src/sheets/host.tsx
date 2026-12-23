import { useActions } from '../lib/actions';
import { useBusiness } from '../lib/session';
import { MovesFilterSheet } from '../screens/moves';
import { NoCostSheet, SalesDatesSheet } from '../screens/sales';
import { StockFilterSheet } from '../screens/stock';
import { BusinessesSheet, CloseBusinessSheet, CloseShopSheet, InviteSheet, RemoveSheet, RevokeSheet, RoleSheet } from './business';
import { CountNoneSheet, CountPartSheet, DropCountSheet, FinishCountSheet } from './count';
import { AddManySheet } from '../screens/labels';
import { DownloadSheet } from './download';
import { ChangeHoldSheet, HoldSheet, LetGoSheet, OpenHoldSheet } from './holds';
import { SaleSheet, UndoSheet } from './moves';
import { AddPhotoSheet, PhotosSheet } from './photos';
import { NewPriceSheet, PriceHistorySheet, UndoPricesSheet } from './prices';
import { ReceiptSheet } from './receipt';
import { MorningEmailSheet, PickSupplierSheet, SendListSheet, SupplierSheet } from './reorder';
import { ArchiveSheet, CorrectSheet, FaultySheet, LinkSheet, ReceiveSheet, ReturnSheet, SellSheet, TransferSheet } from './stock';

const MANAGER = new Set(['add-photo', 'transfer', 'correct', 'faulty', 'archive', 'link', 'undo', 'undo-sale', 'sales-dates', 'no-cost', 'download', 'send-list', 'supplier', 'pick-supplier', 'morning-email', 'count-finish', 'count-drop', 'new-price', 'undo-prices', 'price-history']);
const OWNER = new Set(['invite', 'role', 'remove', 'revoke', 'close-business', 'close-shop']);
/** Draws the one sheet that's open, over whatever page is showing. */
export function ActionHost() {
  const { action: a, close } = useActions(); const { isManager, isOwner } = useBusiness();
  if (!a || (MANAGER.has(a.do) && !isManager) || (OWNER.has(a.do) && !isOwner)) return null;
  switch (a.do) {
    case 'sell': return <SellSheet item={a.item} hold={a.hold} onClose={close} />;
    case 'photos': return <PhotosSheet item={a.item} at={a.at} onClose={close} />;
    case 'add-photo': return <AddPhotoSheet item={a.item} back={a.back} onClose={close} />;
    case 'hold': return <HoldSheet item={a.item} onClose={close} />;
    case 'hold-open': return <OpenHoldSheet id={a.id} onClose={close} />;
    case 'hold-edit': return <ChangeHoldSheet id={a.id} onClose={close} />;
    case 'let-go': return <LetGoSheet id={a.id} onClose={close} />;
    case 'receive': return <ReceiveSheet item={a.item} qty={a.qty} onClose={close} />;
    case 'return': return <ReturnSheet item={a.item} move={a.move} onClose={close} />;
    case 'transfer': return <TransferSheet item={a.item} onClose={close} />;
    case 'correct': return <CorrectSheet item={a.item} onClose={close} />;
    case 'faulty': return <FaultySheet item={a.item} onClose={close} />;
    case 'archive': return <ArchiveSheet item={a.item} onClose={close} />;
    case 'link': return <LinkSheet item={a.item} onClose={close} />;
    case 'undo': return <UndoSheet m={a.move} onClose={close} />;
    case 'sale': return <SaleSheet id={a.sale} onClose={close} />;
    case 'receipt': return <ReceiptSheet id={a.sale} onClose={close} />;
    case 'undo-sale': return <SaleSheet key="undo" id={a.sale} undoing onClose={close} />;
    case 'businesses': return <BusinessesSheet onClose={close} />;
    case 'invite': return <InviteSheet onClose={close} />;
    case 'role': return <RoleSheet member={a.member} onClose={close} />;
    case 'remove': return <RemoveSheet member={a.member} onClose={close} />;
    case 'revoke': return <RevokeSheet id={a.id} email={a.email} onClose={close} />;
    case 'close-business': return <CloseBusinessSheet onClose={close} />;
    case 'close-shop': return <CloseShopSheet id={a.id} name={a.name} onClose={close} />;
    case 'stock-filter': return <StockFilterSheet onClose={close} />;
    case 'moves-filter': return <MovesFilterSheet onClose={close} />;
    case 'sales-dates': return <SalesDatesSheet onClose={close} />;
    case 'no-cost': return <NoCostSheet onClose={close} />;
    case 'send-list': return <SendListSheet supplier={a.supplier} onClose={close} />;
    case 'supplier': return <SupplierSheet id={a.id} then={a.then} onClose={close} />;
    case 'pick-supplier': return <PickSupplierSheet item={a.item} onClose={close} />;
    case 'morning-email': return <MorningEmailSheet onClose={close} />;
    case 'labels-many': return <AddManySheet onClose={close} />;
    case 'count-part': return <CountPartSheet {...a} onClose={close} />;
    case 'count-none': return <CountNoneSheet {...a} onClose={close} />;
    case 'count-finish': return <FinishCountSheet count={a.count} onClose={close} />;
    case 'count-drop': return <DropCountSheet count={a.count} counted={a.counted} onClose={close} />;
    case 'new-price': return <NewPriceSheet item={a.item} onClose={close} />;
    case 'undo-prices': return <UndoPricesSheet change={a.change} parts={a.parts} onClose={close} />;
    case 'price-history': return <PriceHistorySheet item={a.item} onClose={close} />;
    case 'download': return <DownloadSheet what={a.what} onClose={close} />;
  }
}
