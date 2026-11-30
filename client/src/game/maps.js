// Dữ liệu bản đồ phía client (đồng bộ server/src/maps). 7 bản đồ gốc + 20 danh lam thắng cảnh Việt Nam & Thế giới.
import bridge from '../../assets/maps/bridge.json';
import giza from '../../assets/maps/giza.json';
import greatwall from '../../assets/maps/greatwall.json';
import hoguom from '../../assets/maps/hoguom.json';
import paris from '../../assets/maps/paris.json';
import rome from '../../assets/maps/rome.json';
import warehouse from '../../assets/maps/warehouse.json';
import halong from '../../assets/maps/halong.json';
import hoian from '../../assets/maps/hoian.json';
import sapa from '../../assets/maps/sapa.json';
import hue from '../../assets/maps/hue.json';
import danang from '../../assets/maps/danang.json';
import dalat from '../../assets/maps/dalat.json';
import nhatrang from '../../assets/maps/nhatrang.json';
import phuquoc from '../../assets/maps/phuquoc.json';
import saigon from '../../assets/maps/saigon.json';
import mocchau from '../../assets/maps/mocchau.json';
import fuji from '../../assets/maps/fuji.json';
import petra from '../../assets/maps/petra.json';
import machupicchu from '../../assets/maps/machupicchu.json';
import santorini from '../../assets/maps/santorini.json';
import angkor from '../../assets/maps/angkor.json';
import london from '../../assets/maps/london.json';
import newyork from '../../assets/maps/newyork.json';
import seoul from '../../assets/maps/seoul.json';
import rio from '../../assets/maps/rio.json';
import iceland from '../../assets/maps/iceland.json';
import mansion from '../../assets/maps/mansion.json';

export const DEFAULT_MAP_ID = 'warehouse';
export const MAPS = { bridge, giza, greatwall, hoguom, paris, rome, warehouse, halong, hoian, sapa, hue, danang, dalat, nhatrang, phuquoc, saigon, mocchau, fuji, petra, machupicchu, santorini, angkor, london, newyork, seoul, rio, iceland, mansion };

export function getMapData(id) {
  return MAPS[id] || MAPS[DEFAULT_MAP_ID];
}
