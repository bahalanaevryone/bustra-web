import {useData} from '../../hooks/useData'
import {Modal,Status} from '../../components/ui'
import {date,time} from '../../lib/utils'
import {EtaPanel} from '../eta/EtaPanel'
export function BusDetails({tripId,onClose}:{tripId:string;onClose:()=>void}){
 const {feed}=useData(),trip=feed.trips.find(t=>t.id===tripId),bus=feed.buses.find(b=>b.id===trip?.bus_id)
 if(!trip||!bus)return <Modal title="Bus unavailable" onClose={onClose}><p>This trip is no longer publicly available.</p></Modal>
 const origin=feed.terminals.find(t=>t.id===trip.origin_terminal_id),destination=feed.terminals.find(t=>t.id===trip.destination_terminal_id),route=feed.routes.find(r=>r.id===trip.route_id)
 return <Modal title={bus.name?`${bus.name} · ${bus.plate_number}`:bus.plate_number} onClose={onClose}>
 <div className="detail-route"><Status value={trip.status}/><h3>{origin&&destination?`${origin.name} → ${destination.name}`:route?.route_name}</h3></div>
 <p>Departure: {date(trip.departure_at)}, {time(trip.departure_at)} PHT</p>
 <p>{trip.onboard_count} / {bus.capacity} reported passengers</p>
 <EtaPanel tripId={tripId}/>
 </Modal>
}
