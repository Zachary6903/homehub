import { Link } from 'react-router-dom';
import { Settings2 } from 'lucide-react';
import { can, useMe } from '../lib/hooks';
import { SmartTiles } from '../components/SmartTiles';

export default function SmartHomePage() {
  const me = useMe().data;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Home control</h1>
        {can(me, 'admin') && <Link className="btn" to="/admin/smarthome"><Settings2 size={17} />Manage devices</Link>}
      </div>
      <div className="page-body scroll"><SmartTiles /></div>
    </div>
  );
}
