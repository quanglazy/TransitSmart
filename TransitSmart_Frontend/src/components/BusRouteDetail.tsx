import { useEffect, useState } from 'react';
import { getBusLineDetails } from '@/services/api';
import BusRouteSchedule from './BusRouteSchedule';
import StopPreviewCard from './StopPreviewCard';
import { Loader2, ArrowRightLeft, MapPin, Map as MapIcon, List } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';

import BusRouteMap from './BusRouteMap';

interface BusRouteDetailProps {
  routeName: string;
}

export default function BusRouteDetail({ routeName }: BusRouteDetailProps) {
  const { t } = useTranslation();
  const [details, setDetails] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'forward' | 'backward'>('forward');

  const [showMap, setShowMap] = useState(false);
  const [hoveredStop, setHoveredStop] = useState<{ id: string; name: string } | null>(null);
  const [hoverPosition, setHoverPosition] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    const fetchDetails = async () => {
      setLoading(true);
      try {
        const data = await getBusLineDetails(routeName);
        setDetails(data);
        // Reset to forward when new route is selected
        setActiveTab('forward');
      } catch (error) {
        console.error("Failed to fetch bus line details", error);
      } finally {
        setLoading(false);
      }
    };

    if (routeName) {
      fetchDetails();
    }
  }, [routeName]);

  if (loading) {
    return <div className="flex justify-center p-8"><Loader2 className="h-8 w-8 animate-spin text-orange" /></div>;
  }

  if (!details) return null;

  const currentDirection = details.directions.find((d: any) => d.direction === activeTab);

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-100 overflow-hidden">
      <div className="p-4 bg-navy text-white">
        <h2 className="text-xl font-bold">{details.name}</h2>
      </div>

      <div className="flex border-b border-gray-200">
        <button
          onClick={() => setActiveTab('forward')}
          className={cn(
            "flex-1 py-3 text-sm font-medium transition-colors relative",
            activeTab === 'forward'
              ? "text-orange"
              : "text-gray-600 hover:text-navy hover:bg-gray-50"
          )}
        >
          {t('routeDetail.forward')}
          {activeTab === 'forward' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-orange" />
          )}
        </button>
        <button
          onClick={() => setActiveTab('backward')}
          className={cn(
            "flex-1 py-3 text-sm font-medium transition-colors relative",
            activeTab === 'backward'
              ? "text-orange"
              : "text-gray-600 hover:text-navy hover:bg-gray-50"
          )}
        >
          {t('routeDetail.backward')}
          {activeTab === 'backward' && (
            <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-orange" />
          )}
        </button>
      </div>

      <div className="p-4">
        {currentDirection ? (
          <>
            <div className="mb-4 flex items-center text-sm text-gray-500">
              <ArrowRightLeft className="w-4 h-4 mr-2" />
              <span>{currentDirection.headsign}</span>
            </div>

            <div className="mb-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-navy flex items-center">
                  <MapPin className="w-4 h-4 mr-2 text-orange" />
                  {t('routeDetail.stopsList')}
                </h3>
                <button
                  onClick={() => setShowMap(!showMap)}
                  className="flex items-center text-sm font-medium text-blue-600 hover:text-blue-700"
                >
                  {showMap ? <List className="w-4 h-4 mr-1" /> : <MapIcon className="w-4 h-4 mr-1" />}
                  {showMap ? t('routeDetail.viewList') : t('routeDetail.viewMap')}
                </button>
              </div>

              <div className={cn("transition-all duration-300", showMap ? "flex flex-col lg:flex-row h-[500px] gap-4" : "")}>
                {showMap && (
                  <div className="flex-1 rounded-lg overflow-hidden border border-gray-200">
                    <BusRouteMap stops={currentDirection.stops} />
                  </div>
                )}

                <div className={cn(
                  showMap ? "w-full lg:w-[350px] shrink-0" : "",
                  "max-h-[300px] lg:max-h-[500px] overflow-y-auto pr-2 custom-scrollbar relative"
                )}>
                  <div className="relative ml-4 pl-4 border-l-2 border-gray-200 space-y-4">
                    {currentDirection.stops.map((stop: any) => (
                      <div
                        key={stop.id}
                        className="relative group cursor-pointer"
                        onMouseEnter={(e) => {
                          // Đặt thẻ thông tin cạnh điểm dừng đang rê chuột, theo vị trí offset trong danh sách
                          setHoveredStop(stop);
                          setHoverPosition({
                            top: e.currentTarget.offsetTop,
                            left: e.currentTarget.offsetLeft + 20 // Offset right
                          });
                        }}
                        onMouseLeave={() => setHoveredStop(null)}
                      >
                        <div className={`absolute -left-[21px] top-1.5 w-3 h-3 rounded-full border-2 transition-colors ${hoveredStop?.id === stop.id ? 'bg-orange border-orange scale-125' : 'bg-white border-orange'}`} />
                        <p className={`text-sm font-medium transition-colors ${hoveredStop?.id === stop.id ? 'text-orange' : 'text-gray-800'}`}>{stop.name}</p>
                      </div>
                    ))}
                  </div>

                  {/* Thẻ xem trước đặt ngoài danh sách (absolute trong vùng cuộn) để không bị che bởi z-index */}
                  {hoveredStop && hoverPosition && (
                    <StopPreviewCard
                      stopName={hoveredStop.name}
                      onClose={() => setHoveredStop(null)}
                      style={{
                        top: hoverPosition.top,
                        left: 50, // Fixed offset inside relative container
                        zIndex: 1000,
                        marginLeft: '50%' // Push towards center/right
                      }}
                    />
                  )}
                </div>
              </div>
            </div>



            <div className="border-t border-gray-100 pt-4">
              <BusRouteSchedule routeId={currentDirection.route_id} />
            </div>

            <div className="mt-6 border-t border-gray-100 pt-4">

            </div>
          </>
        ) : (
          <div className="text-center py-8 text-gray-500">
            {t('routeDetail.noData')}
          </div>
        )}
      </div>
    </div>
  );
}
