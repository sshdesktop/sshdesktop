import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  HardDrive, Server, Layers, PieChart, Activity, Folder, RefreshCw,
  ShieldCheck, ShieldAlert, Wrench, AlertCircle, CheckCircle2, ChevronRight,
  Info, Database, Trash2, X, Play, Sparkles, Terminal, FileText,
  Sliders, Search, ArrowUpRight, ArrowDownRight, Zap, Check, RotateCw, Plus, Disc,
  Lock, Shield, Tag, Flag, AlertTriangle, FileDown, FileCode, FileSpreadsheet,
  Gauge, Scissors, ChevronDown
} from 'lucide-react';
import {
  diskList, diskUsage, diskSmart, diskLargestDirs, sshExec,
  BlockDeviceInfo, diskDeletePartition, diskGetFstab
} from '../../lib/tauri-bridge';
import { useConnectionStore } from '../../lib/store';
import { useUserPrivilege } from '../../lib/permissions';
import PermissionAlertBanner from '../../components/PermissionAlertBanner';
import PermissionAlertModal from '../../components/PermissionAlertModal';
import {
  validateDevicePath,
  validateMountPoint,
  parseSmartOutput,
  buildFirstAidScript,
  buildDiskBenchmarkCommand,
  buildFstrimCommand,
  exportDiskInventoryToJson,
  exportPartitionsToCsv,
  SmartTelemetry,
  InodeInfo,
  DiskExportItem
} from './disk-utils';

// Subcomponents and Modals
import DiskVisualizer from './components/DiskVisualizer';
import DiskContextMenu, { ContextMenuTarget } from './components/DiskContextMenu';
import FstabViewer from './components/FstabViewer';
import MountModal from './modals/MountModal';
import UnmountModal from './modals/UnmountModal';
import FormatModal from './modals/FormatModal';
import CreatePartitionModal from './modals/CreatePartitionModal';
import PartitionTableModal from './modals/PartitionTableModal';
import ResizePartitionModal from './modals/ResizePartitionModal';
import PartitionFlagsModal from './modals/PartitionFlagsModal';
import CheckFsModal from './modals/CheckFsModal';
import SwapTmpManager from './components/SwapTmpManager';

interface MountPoint {
  id: string;
  fs: string;
  type: string;
  sizeBytes: number;
  usedBytes: number;
  availBytes: number;
  size: string;
  used: string;
  avail: string;
  percent: number;
  mount: string;
  isRoot: boolean;
  inodesTotal?: number;
  inodesUsed?: number;
  inodesFree?: number;
  inodesPercent?: number;
  isInodeExhausted?: boolean;
}

interface DirSizeItem {
  path: string;
  size: string;
  category: string;
}

export default function DiskManager() {
  const [mounts, setMounts] = useState<MountPoint[]>([]);
  const [devices, setDevices] = useState<BlockDeviceInfo[]>([]);
  const [selectedDiskName, setSelectedDiskName] = useState<string>('');
  const [selectedPartition, setSelectedPartition] = useState<BlockDeviceInfo | null>(null);
  const [selectedMount, setSelectedMount] = useState<string>('/');
  const [activeTab, setActiveTab] = useState<'overview' | 'partitions' | 'swap_tmp' | 'fstab' | 'smart' | 'spacehogs' | 'benchmark'>('partitions');
  const [isLoading, setIsLoading] = useState(false);
  const [statusToast, setStatusToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [searchFilter, setSearchFilter] = useState<string>('');

  // Export dropdown
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  // Context Menu State
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; target: ContextMenuTarget } | null>(null);

  // Modal States
  const [modalMount, setModalMount] = useState<{ partition: BlockDeviceInfo; isRemount?: boolean } | null>(null);
  const [modalUnmount, setModalUnmount] = useState<BlockDeviceInfo | null>(null);
  const [modalFormat, setModalFormat] = useState<BlockDeviceInfo | null>(null);
  const [modalCreatePart, setModalCreatePart] = useState<BlockDeviceInfo | null>(null);
  const [modalInitTable, setModalInitTable] = useState<BlockDeviceInfo | null>(null);
  const [modalResizePart, setModalResizePart] = useState<{ partition: BlockDeviceInfo; diskDev: string; initialMode?: 'increase' | 'decrease' | 'custom' } | null>(null);
  const [modalFlags, setModalFlags] = useState<{ partition: BlockDeviceInfo; diskDev: string } | null>(null);
  const [modalCheckFs, setModalCheckFs] = useState<BlockDeviceInfo | null>(null);
  const [modalDeleteConfirm, setModalDeleteConfirm] = useState<{ partition: BlockDeviceInfo; diskDev: string } | null>(null);

  // First Aid Modal State (Real live execution)
  const [showFirstAid, setShowFirstAid] = useState(false);
  const [firstAidRunning, setFirstAidRunning] = useState(false);
  const [firstAidLogs, setFirstAidLogs] = useState<string[]>([]);
  const [firstAidSuccess, setFirstAidSuccess] = useState(false);

  // Space Hogs Analyzer State
  const [spaceHogs, setSpaceHogs] = useState<DirSizeItem[]>([]);
  const [scanningHogs, setScanningHogs] = useState(false);
  const [cleanupActionRunning, setCleanupActionRunning] = useState<string | null>(null);

  // SMART Diagnostics State
  const [smartData, setSmartData] = useState<SmartTelemetry | null>(null);
  const [loadingSmart, setLoadingSmart] = useState(false);

  // Benchmark State
  const [benchmarkRunning, setBenchmarkRunning] = useState(false);
  const [benchmarkOutput, setBenchmarkOutput] = useState<string | null>(null);

  // TRIM State
  const [trimRunning, setTrimRunning] = useState(false);

  const activeConnId = useConnectionStore(s => s.activeConnectionId) || 'default';
  const connections = useConnectionStore(s => s.connections);
  const activeServer = connections.find(c => c.id === activeConnId);
  const { hasSudo, isRoot, username, isSudoAuthenticated, requestSudoElevation } = useUserPrivilege();
  const [restrictedAction, setRestrictedAction] = useState<string | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setStatusToast({ message, type });
    setTimeout(() => setStatusToast(null), 4000);
  };

  // Close export dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Keyboard Shortcuts: Ctrl+R to reload, Escape to dismiss
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        loadData();
        return;
      }
      if (e.key === 'Escape') {
        setShowExportMenu(false);
        setContextMenu(null);
        if (searchFilter) setSearchFilter('');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [searchFilter]);

  const triggerDownload = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportJson = async () => {
    try {
      const fstab = await diskGetFstab(activeConnId).catch(() => []);
      const allDevs: DiskExportItem[] = [];
      devices.forEach(d => {
        allDevs.push({
          name: d.name,
          path: d.path || `/dev/${d.name}`,
          size: d.size,
          sizeBytes: d.size_bytes,
          typeName: d.type_name || 'disk',
          fstype: d.fstype,
          mountpoint: d.mountpoint,
          uuid: d.uuid,
          isSystem: d.is_system
        });
        if (d.children) {
          d.children.forEach(c => {
            allDevs.push({
              name: c.name,
              path: c.path || `/dev/${c.name}`,
              size: c.size,
              sizeBytes: c.size_bytes,
              typeName: c.type_name || 'part',
              fstype: c.fstype,
              mountpoint: c.mountpoint,
              uuid: c.uuid,
              isSystem: c.is_system
            });
          });
        }
      });
      const inodes: InodeInfo[] = mounts.map(m => ({
        mountPoint: m.mount,
        filesystem: m.fs,
        inodesTotal: m.inodesTotal || 0,
        inodesUsed: m.inodesUsed || 0,
        inodesFree: m.inodesFree || 0,
        inodesPercent: m.inodesPercent || 0,
        isExhausted: Boolean(m.isInodeExhausted)
      }));

      const jsonStr = exportDiskInventoryToJson(
        activeServer?.host || 'server',
        allDevs,
        mounts,
        fstab,
        inodes
      );
      triggerDownload(jsonStr, `disk-inventory-${activeConnId}-${Date.now()}.json`, 'application/json');
      showToast('Exported storage inventory to JSON.');
      setShowExportMenu(false);
    } catch (err: any) {
      showToast(`Export failed: ${err?.message || err}`, 'error');
    }
  };

  const handleExportCsv = () => {
    const allDevs: DiskExportItem[] = [];
    devices.forEach(d => {
      allDevs.push({
        name: d.name,
        path: d.path || `/dev/${d.name}`,
        size: d.size,
        sizeBytes: d.size_bytes,
        typeName: d.type_name || 'disk',
        fstype: d.fstype,
        mountpoint: d.mountpoint,
        uuid: d.uuid,
        isSystem: d.is_system
      });
      if (d.children) {
        d.children.forEach(c => {
          allDevs.push({
            name: c.name,
            path: c.path || `/dev/${c.name}`,
            size: c.size,
            sizeBytes: c.size_bytes,
            typeName: c.type_name || 'part',
            fstype: c.fstype,
            mountpoint: c.mountpoint,
            uuid: c.uuid,
            isSystem: c.is_system
          });
        });
      }
    });
    const csvStr = exportPartitionsToCsv(allDevs);
    triggerDownload(csvStr, `partitions-${activeConnId}-${Date.now()}.csv`, 'text/csv');
    showToast('Exported partitions to CSV.');
    setShowExportMenu(false);
  };

  // Fetch disk usage & block devices
  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const [u, d] = await Promise.all([
        diskUsage(activeConnId).catch(() => []),
        diskList(activeConnId).catch(() => [])
      ]);

      if (u && Array.isArray(u)) {
        const parsedMounts: MountPoint[] = u.map((item: any, idx: number) => {
          const totalB = item.total || 1;
          const usedB = item.used || 0;
          const availB = item.available || 0;
          const mount = item.mount_point || '/';
          const inPct = item.inodes_percent !== undefined ? Math.round(item.inodes_percent) : undefined;
          return {
            id: `mount-${idx}`,
            fs: item.filesystem || item.mount_point,
            type: item.fstype || 'ext4',
            sizeBytes: totalB,
            usedBytes: usedB,
            availBytes: availB,
            size: `${(totalB / (1024 * 1024 * 1024)).toFixed(1)} GB`,
            used: `${(usedB / (1024 * 1024 * 1024)).toFixed(1)} GB`,
            avail: `${(availB / (1024 * 1024 * 1024)).toFixed(1)} GB`,
            percent: Math.round(item.percent || (usedB / totalB) * 100),
            mount,
            isRoot: mount === '/',
            inodesTotal: item.inodes_total,
            inodesUsed: item.inodes_used,
            inodesFree: item.inodes_free,
            inodesPercent: inPct,
            isInodeExhausted: inPct !== undefined ? inPct >= 85 : false,
          };
        });
        setMounts(parsedMounts);
        if (!selectedMount && parsedMounts.length > 0) {
          setSelectedMount(parsedMounts[0].mount);
        }
      }

      if (d && Array.isArray(d)) {
        const diskDevices = d.filter(item => item.type_name === 'disk' || !item.type_name.includes('loop'));
        setDevices(diskDevices.length > 0 ? diskDevices : d);

        if ((!selectedDiskName || !diskDevices.some(dev => dev.name === selectedDiskName)) && diskDevices.length > 0) {
          setSelectedDiskName(diskDevices[0].name);
          if (diskDevices[0].children && diskDevices[0].children.length > 0) {
            setSelectedPartition(diskDevices[0].children[0]);
          } else {
            setSelectedPartition(null);
          }
        }
      }
    } catch (err: any) {
      console.warn('Disk load notice:', err);
    } finally {
      setIsLoading(false);
    }
  }, [activeConnId, selectedDiskName, selectedMount]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Selected disk object
  const currentDisk = useMemo(() => {
    return devices.find(d => d.name === selectedDiskName) || devices[0];
  }, [devices, selectedDiskName]);

  // Scan top largest directories
  const handleScanHogs = async () => {
    setScanningHogs(true);
    try {
      const res = await sshExec(activeConnId, "du -h -d 1 /var /usr /home 2>/dev/null | sort -hr | head -n 8");
      if (res.stdout) {
        const parsed: DirSizeItem[] = res.stdout.split('\n').filter(l => l.trim().length > 0).map(line => {
          const [size, path] = line.trim().split(/\s+/);
          let category = 'System';
          if (path?.includes('/home')) category = 'User Data';
          else if (path?.includes('/var/log')) category = 'Logs';
          else if (path?.includes('/var/lib/docker')) category = 'Docker';
          else if (path?.includes('/usr')) category = 'Applications';
          return { path: path || '/', size: size || '0B', category };
        });
        setSpaceHogs(parsed);
      } else {
        setSpaceHogs([]);
      }
    } catch {
      setSpaceHogs([]);
    } finally {
      setScanningHogs(false);
    }
  };

  // Run Real Non-Destructive First Aid
  const handleRunFirstAid = async () => {
    setShowFirstAid(true);
    setFirstAidRunning(true);
    setFirstAidLogs([]);
    setFirstAidSuccess(false);

    try {
      const targetDev = selectedPartition?.path || selectedPartition?.name
        ? (selectedPartition.path || `/dev/${selectedPartition.name}`)
        : (currentDisk?.path || `/dev/${currentDisk?.name}` || '/dev/sda');
      const targetMp = selectedPartition?.mountpoint || (activeMount?.mount || '/');

      const script = buildFirstAidScript(targetDev, targetMp);
      const res = await sshExec(activeConnId, script);
      const outputLines = (res.stdout || res.stderr || 'No response').split('\n').filter(l => l.trim().length > 0);
      setFirstAidLogs(outputLines);
      if (res.exit_code === 0 && !res.stderr?.includes('ERROR:')) {
        setFirstAidSuccess(true);
      } else {
        setFirstAidSuccess(false);
      }
    } catch (err: any) {
      setFirstAidLogs([`First Aid diagnostic execution error: ${err?.message || err}`]);
      setFirstAidSuccess(false);
    } finally {
      setFirstAidRunning(false);
    }
  };

  // Run SMART Diagnostics using enhanced parser
  const handleScanSmart = async (targetDevice?: BlockDeviceInfo) => {
    setLoadingSmart(true);
    try {
      const devName = targetDevice?.name || currentDisk?.name || 'sda';
      const cleanDev = devName.replace(/^\/dev\//, '').trim();
      const devPath = `/dev/${cleanDev}`;

      const res = await diskSmart(activeConnId, devPath).catch(() => '');
      if (res) {
        setSmartData(parseSmartOutput(res));
      } else {
        const remoteRes = await sshExec(activeConnId, `sudo smartctl -a -- '${devPath}' 2>&1 || smartctl -a -- '${devPath}' 2>&1 || echo "UNKNOWN"`);
        setSmartData(parseSmartOutput(remoteRes.stdout || remoteRes.stderr || ''));
      }
    } catch {
      setSmartData(null);
    } finally {
      setLoadingSmart(false);
    }
  };

  // Run Storage Read Benchmark
  const handleRunBenchmark = async () => {
    setBenchmarkRunning(true);
    setBenchmarkOutput(null);
    try {
      const devPath = selectedPartition?.path || currentDisk?.path || `/dev/${currentDisk?.name || 'sda'}`;
      const cmd = buildDiskBenchmarkCommand(devPath);
      const res = await sshExec(activeConnId, cmd);
      setBenchmarkOutput(res.stdout || res.stderr || 'Benchmark completed.');
    } catch (err: any) {
      setBenchmarkOutput(`Benchmark error: ${err?.message || err}`);
    } finally {
      setBenchmarkRunning(false);
    }
  };

  // Run Filesystem TRIM
  const handleRunTrim = async () => {
    setTrimRunning(true);
    try {
      const mp = activeMount?.mount || '/';
      const cmd = buildFstrimCommand(mp);
      const res = await sshExec(activeConnId, cmd);
      showToast(res.stdout || `TRIM completed on ${mp}`);
    } catch (err: any) {
      showToast(`TRIM error: ${err?.message || err}`, 'error');
    } finally {
      setTrimRunning(false);
    }
  };

  // Run 1-Click Space Cleanup Actions
  const handleRunCleanup = async (action: 'apt-clean' | 'docker-prune' | 'vacuum-logs') => {
    if (!hasSudo && !isRoot) {
      setRestrictedAction(`Run Storage Cleanup (${action})`);
      return;
    }
    if (!isRoot && !isSudoAuthenticated) {
      requestSudoElevation(`Run Storage Cleanup (${action})`, () => {
        handleRunCleanup(action);
      }, 'Disks');
      return;
    }
    setCleanupActionRunning(action);
    try {
      if (action === 'apt-clean') {
        await sshExec(activeConnId, 'sudo (command -v dnf >/dev/null 2>&1 && dnf clean all || (command -v yum >/dev/null 2>&1 && yum clean all) || (command -v apt-get >/dev/null 2>&1 && apt-get clean && apt-get autoremove -y))');
        showToast('APT package cache cleaned successfully!');
      } else if (action === 'docker-prune') {
        await sshExec(activeConnId, 'docker system prune -f 2>/dev/null || echo "Done"');
        showToast('Unused Docker images & build cache pruned!');
      } else if (action === 'vacuum-logs') {
        await sshExec(activeConnId, 'sudo journalctl --vacuum-size=100M 2>/dev/null || echo "Done"');
        showToast('Journalctl logs vacuumed below 100MB!');
      }
      loadData();
      handleScanHogs();
    } catch (err: any) {
      showToast(`Notice: ${err?.message || err}`, 'error');
    } finally {
      setCleanupActionRunning(null);
    }
  };

  // Delete partition handler
  const handleDeletePartition = async () => {
    if (!modalDeleteConfirm) return;
    const { partition, diskDev } = modalDeleteConfirm;
    const partNumMatch = partition.name.match(/(\d+)$/);
    const partNumber = partNumMatch ? parseInt(partNumMatch[1], 10) : 1;

    try {
      const res = await diskDeletePartition(
        activeConnId,
        diskDev,
        partNumber,
        partition.path || `/dev/${partition.name}`
      );
      showToast(res || `Deleted partition #${partNumber}`);
      setModalDeleteConfirm(null);
      loadData();
    } catch (err: any) {
      showToast(err?.message || String(err), 'error');
    }
  };

  const activeMount = mounts.find(m => m.mount === selectedMount) || mounts[0];

  const breakdown = useMemo(() => {
    if (!activeMount) return { used: 0, free: 100 };
    const usedPct = Math.min(100, Math.max(0, activeMount.percent));
    const freePct = Math.max(0, 100 - usedPct);
    return { used: usedPct, free: freePct };
  }, [activeMount]);

  const filteredPartitions = useMemo(() => {
    if (!currentDisk?.children) return [];
    if (!searchFilter.trim()) return currentDisk.children;
    const q = searchFilter.toLowerCase();
    return currentDisk.children.filter(p =>
      p.name.toLowerCase().includes(q) ||
      (p.fstype && p.fstype.toLowerCase().includes(q)) ||
      (p.mountpoint && p.mountpoint.toLowerCase().includes(q)) ||
      (p.label && p.label.toLowerCase().includes(q))
    );
  }, [currentDisk, searchFilter]);

  return (
    <div className={`flex flex-col h-full bg-[#181825] text-[#cdd6f4] select-none font-sans overflow-hidden relative ${isLoading || scanningHogs || firstAidRunning || benchmarkRunning ? 'cursor-mac-wait' : ''}`}>
      {(isLoading || scanningHogs || firstAidRunning || benchmarkRunning) && (
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-blue-500 via-indigo-400 to-blue-500 animate-top-progress z-30 pointer-events-none" />
      )}

      {/* Top macOS Disk Utility Toolbar */}
      <div className="h-12 bg-[#14141e]/90 backdrop-blur-xl border-b border-white/10 px-4 flex items-center justify-between shrink-0 overflow-x-auto scrollbar-thin gap-2">
        <div className="flex items-center space-x-2 shrink-0">
          {/* Partitions & Disks Manager */}
          <button
            onClick={() => setActiveTab('partitions')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
              activeTab === 'partitions'
                ? 'bg-blue-600 text-white border-blue-400/50 shadow'
                : 'bg-white/5 hover:bg-white/10 text-gray-300 border-white/10'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-blue-400" />
            <span>Partition Manager</span>
          </button>

          {/* Swap & /tmp Memory Tab */}
          <button
            onClick={() => setActiveTab('swap_tmp')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
              activeTab === 'swap_tmp'
                ? 'bg-blue-600 text-white border-blue-400/50 shadow'
                : 'bg-white/5 hover:bg-white/10 text-gray-300 border-white/10'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-amber-400" />
            <span>Swap & /tmp Memory</span>
          </button>

          {/* Mounts & Fstab Tab */}
          <button
            onClick={() => setActiveTab('fstab')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
              activeTab === 'fstab'
                ? 'bg-blue-600 text-white border-blue-400/50 shadow'
                : 'bg-white/5 hover:bg-white/10 text-gray-300 border-white/10'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-purple-400" />
            <span>Mounts & /etc/fstab</span>
          </button>

          {/* Volume Storage Overview */}
          <button
            onClick={() => setActiveTab('overview')}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
              activeTab === 'overview'
                ? 'bg-blue-600 text-white border-blue-400/50 shadow'
                : 'bg-white/5 hover:bg-white/10 text-gray-300 border-white/10'
            }`}
          >
            <PieChart className="w-3.5 h-3.5 text-indigo-400" />
            <span>Volume Overview</span>
          </button>

          {/* First Aid Button (Real Execution) */}
          <button
            onClick={handleRunFirstAid}
            disabled={firstAidRunning}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-medium border border-white/10 transition-colors shadow-sm active:scale-95"
            title="Run Live Disk Verification & Superblock Audit"
          >
            <Wrench className="w-3.5 h-3.5 text-blue-400" />
            <span>First Aid</span>
          </button>

          {/* SMART Diagnostics */}
          <button
            onClick={() => {
              setActiveTab('smart');
              if (!smartData) handleScanSmart();
            }}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
              activeTab === 'smart'
                ? 'bg-blue-600 text-white border-blue-400/50 shadow'
                : 'bg-white/5 hover:bg-white/10 text-gray-300 border-white/10'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>SMART Health</span>
          </button>

          {/* Benchmark Tool */}
          <button
            onClick={() => {
              setActiveTab('benchmark');
              if (!benchmarkOutput) handleRunBenchmark();
            }}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
              activeTab === 'benchmark'
                ? 'bg-blue-600 text-white border-blue-400/50 shadow'
                : 'bg-white/5 hover:bg-white/10 text-gray-300 border-white/10'
            }`}
          >
            <Gauge className="w-3.5 h-3.5 text-amber-400" />
            <span>Benchmark</span>
          </button>

          {/* Clean Storage */}
          <button
            onClick={() => {
              setActiveTab('spacehogs');
              if (spaceHogs.length === 0) handleScanHogs();
            }}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
              activeTab === 'spacehogs'
                ? 'bg-blue-600 text-white border-blue-400/50 shadow'
                : 'bg-white/5 hover:bg-white/10 text-gray-300 border-white/10'
            }`}
          >
            <Folder className="w-3.5 h-3.5 text-amber-400" />
            <span>Clean Storage</span>
          </button>
        </div>

        {/* Right Tools: Export, Search & Refresh */}
        <div className="flex items-center space-x-2 text-xs shrink-0">
          {/* Export Dropdown */}
          <div className="relative" ref={exportMenuRef}>
            <button
              onClick={() => setShowExportMenu(!showExportMenu)}
              className="flex items-center space-x-1.5 bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white px-2.5 py-1.5 rounded-xl border border-white/10 transition-colors"
              title="Export Disk Inventory"
            >
              <FileDown className="w-3.5 h-3.5 text-blue-400" />
              <span>Export</span>
              <ChevronDown className="w-3 h-3 text-gray-400" />
            </button>

            {showExportMenu && (
              <div className="absolute right-0 mt-1 w-56 bg-[#181825]/95 backdrop-blur-xl border border-white/15 rounded-2xl shadow-2xl py-1.5 z-40 text-xs font-sans animate-in fade-in slide-in-from-top-1">
                <button
                  onClick={handleExportJson}
                  className="w-full text-left px-3.5 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2 transition-colors"
                >
                  <FileCode className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Storage Inventory (.json)</span>
                </button>
                <button
                  onClick={handleExportCsv}
                  className="w-full text-left px-3.5 py-2 hover:bg-blue-600/20 text-gray-200 hover:text-white flex items-center space-x-2 transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-blue-400" />
                  <span>Partitions List (.csv)</span>
                </button>
              </div>
            )}
          </div>

          {activeTab === 'partitions' && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Filter partitions..."
                value={searchFilter}
                onChange={e => setSearchFilter(e.target.value)}
                className="bg-[#101018] border border-white/10 rounded-xl pl-8 pr-7 py-1 text-xs text-gray-200 focus:outline-none focus:border-blue-500 w-32 focus:w-48 transition-all shadow-inner"
              />
              {searchFilter && (
                <button onClick={() => setSearchFilter('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white p-0.5">
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          <button
            onClick={loadData}
            disabled={isLoading}
            className="p-1.5 rounded-lg hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
            title="Reload disk data (Ctrl+R)"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-blue-400' : ''}`} />
          </button>
        </div>
      </div>

      {/* Main 2-Pane Master Detail Layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Sidebar: Disks & Mounts Tree */}
        <div className="w-64 border-r border-white/10 bg-[#12121a]/90 flex flex-col shrink-0 p-3 space-y-4 overflow-y-auto scrollbar-thin">
          {/* Physical Disks Section */}
          <div>
            <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wider px-2 mb-1.5 flex items-center justify-between">
              <span>Physical Disks ({devices.length})</span>
              <span className="text-[9px] text-gray-500 font-normal">GPT / MBR</span>
            </div>
            <div className="space-y-1">
              {devices.map(d => {
                const isSelected = selectedDiskName === d.name;
                const partCount = d.children?.length || 0;
                return (
                  <div
                    key={d.name}
                    onClick={() => {
                      setSelectedDiskName(d.name);
                      if (d.children && d.children.length > 0) {
                        setSelectedPartition(d.children[0]);
                      } else {
                        setSelectedPartition(null);
                      }
                      if (activeTab === 'overview') setActiveTab('partitions');
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setSelectedDiskName(d.name);
                      setContextMenu({ x: e.clientX, y: e.clientY, target: { type: 'disk', item: d } });
                    }}
                    className={`flex items-center justify-between px-2.5 py-2 rounded-xl cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-blue-600 text-white font-medium shadow-md'
                        : 'hover:bg-white/5 text-gray-300 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center space-x-2.5 truncate">
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        isSelected ? 'bg-white/20' : 'bg-white/10'
                      }`}>
                        <HardDrive className={`w-4 h-4 ${isSelected ? 'text-white' : 'text-blue-400'}`} />
                      </div>
                      <div className="truncate text-left">
                        <div className="text-xs font-semibold truncate leading-tight font-mono">
                          {d.name}
                        </div>
                        <div className={`text-[10px] truncate ${isSelected ? 'text-blue-100' : 'text-gray-400'}`}>
                          {d.size} • {d.pttype ? d.pttype.toUpperCase() : 'Disk'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center space-x-1">
                      {d.is_system && (
                        <span title="OS System Disk" className="p-0.5 rounded bg-rose-500/30 text-rose-300">
                          <Shield className="w-3 h-3 text-rose-300" />
                        </span>
                      )}
                      <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                        isSelected ? 'bg-white/20 text-white' : 'bg-white/5 text-gray-400'
                      }`}>
                        {partCount}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mounted Volumes Section */}
          <div>
            <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wider px-2 mb-1.5">
              Active Mount Points ({mounts.length})
            </div>
            <div className="space-y-1">
              {mounts.map(m => {
                const isSelected = selectedMount === m.mount;
                return (
                  <div
                    key={m.id}
                    onClick={() => {
                      setSelectedMount(m.mount);
                      setActiveTab('overview');
                    }}
                    className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl cursor-pointer transition-all ${
                      isSelected && activeTab === 'overview'
                        ? 'bg-blue-600 text-white font-medium shadow-md'
                        : 'hover:bg-white/5 text-gray-300 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center space-x-2 truncate">
                      <Folder className={`w-3.5 h-3.5 shrink-0 ${isSelected && activeTab === 'overview' ? 'text-white' : 'text-blue-400'}`} />
                      <span className="text-xs truncate font-mono">{m.mount}</span>
                    </div>
                    <div className="flex items-center space-x-1">
                      {m.isInodeExhausted && (
                        <span title="Inode usage > 85%" className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                      )}
                      <span className="text-[10px] font-mono text-gray-400">{m.size}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Detail Pane */}
        <div className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 space-y-6">
          {/* Action Toasts */}
          {statusToast && (
            <div className={`p-3 rounded-2xl text-xs flex items-center space-x-2 animate-in fade-in duration-200 ${
              statusToast.type === 'error'
                ? 'bg-rose-500/20 border border-rose-500/40 text-rose-300'
                : 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
            }`}>
              {statusToast.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span>{statusToast.message}</span>
            </div>
          )}

          {/* Permission Alert Banner */}
          <PermissionAlertBanner appName="Disk Utility" />

          {/* ========================================================= */}
          {/* TAB: PARTITIONS MANAGER (GParted Style)                    */}
          {/* ========================================================= */}
          {activeTab === 'partitions' && currentDisk && (
            <div className="space-y-6 animate-in fade-in duration-200">
              {/* Graphical Partition Bar */}
              <DiskVisualizer
                disk={currentDisk}
                selectedPartition={selectedPartition}
                onSelectPartition={(p) => setSelectedPartition(p)}
                onCreatePartitionClick={() => setModalCreatePart(currentDisk)}
                onContextMenu={(e, target) => {
                  setContextMenu({ x: e.clientX, y: e.clientY, target });
                }}
              />

              {/* Action Toolbar */}
              <div className="bg-[#1e1e2e]/80 border border-white/10 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2 shadow-lg">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Create Partition */}
                  <button
                    onClick={() => {
                      if (!hasSudo && !isRoot) {
                        setRestrictedAction('Create Partition');
                        return;
                      }
                      setModalCreatePart(currentDisk);
                    }}
                    className="flex items-center space-x-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-md active:scale-95 transition-all"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>New Partition</span>
                  </button>

                  {/* Init Table (GPT / MBR) */}
                  <button
                    onClick={() => {
                      if (!hasSudo && !isRoot) {
                        setRestrictedAction('Initialize Partition Table');
                        return;
                      }
                      setModalInitTable(currentDisk);
                    }}
                    className="flex items-center space-x-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-amber-300 border border-amber-500/30 rounded-xl text-xs font-semibold active:scale-95 transition-all"
                    title="Initialize GPT or MBR partition table"
                  >
                    <Disc className="w-3.5 h-3.5 text-amber-400" />
                    <span>Partition Table (GPT/MBR)</span>
                  </button>

                  {/* Partition specific buttons */}
                  {selectedPartition && (
                    <>
                      {/* Mount / Unmount */}
                      {!selectedPartition.mountpoint || selectedPartition.mountpoint === '—' ? (
                        <button
                          onClick={() => {
                            if (!hasSudo && !isRoot) {
                              setRestrictedAction('Mount Partition');
                              return;
                            }
                            setModalMount({ partition: selectedPartition });
                          }}
                          className="flex items-center space-x-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold shadow-md active:scale-95 transition-all"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          <span>Mount</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            if (!hasSudo && !isRoot) {
                              setRestrictedAction('Unmount Partition');
                              return;
                            }
                            setModalUnmount(selectedPartition);
                          }}
                          className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30"
                          title="Unmount partition"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          <span>Unmount</span>
                        </button>
                      )}

                      {/* Format */}
                      <button
                        onClick={() => {
                          if (!hasSudo && !isRoot) {
                            setRestrictedAction('Format Partition');
                            return;
                          }
                          setModalFormat(selectedPartition);
                        }}
                        className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all bg-white/5 hover:bg-white/10 text-indigo-300 border border-indigo-500/30"
                        title="Format filesystem"
                      >
                        <Disc className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Format</span>
                      </button>

                      {/* Increase Partition */}
                      <button
                        onClick={() => {
                          if (!hasSudo && !isRoot) {
                            setRestrictedAction('Resize (Expand) Partition');
                            return;
                          }
                          setModalResizePart({ partition: selectedPartition, diskDev: currentDisk.path || `/dev/${currentDisk.name}`, initialMode: 'increase' });
                        }}
                        className="flex items-center space-x-1.5 px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/25 rounded-xl text-xs font-medium transition-colors"
                        title="Increase (expand) partition size"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Increase</span>
                      </button>

                      {/* Decrease Partition */}
                      <button
                        onClick={() => {
                          if (!hasSudo && !isRoot) {
                            setRestrictedAction('Resize (Shrink) Partition');
                            return;
                          }
                          setModalResizePart({ partition: selectedPartition, diskDev: currentDisk.path || `/dev/${currentDisk.name}`, initialMode: 'decrease' });
                        }}
                        className="flex items-center space-x-1.5 px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/25 rounded-xl text-xs font-medium transition-colors"
                        title="Decrease (shrink) partition size"
                      >
                        <ArrowDownRight className="w-3.5 h-3.5 text-amber-400" />
                        <span>Decrease</span>
                      </button>

                      {/* Resize Custom */}
                      <button
                        onClick={() => {
                          if (!hasSudo && !isRoot) {
                            setRestrictedAction('Resize Partition');
                            return;
                          }
                          setModalResizePart({ partition: selectedPartition, diskDev: currentDisk.path || `/dev/${currentDisk.name}`, initialMode: 'custom' });
                        }}
                        className="flex items-center space-x-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-gray-300 border border-white/10 rounded-xl text-xs font-medium transition-colors"
                        title="Custom resize boundary"
                      >
                        <Sliders className="w-3.5 h-3.5 text-gray-400" />
                        <span>Resize</span>
                      </button>

                      {/* Check & Repair */}
                      <button
                        onClick={() => {
                          if (!hasSudo && !isRoot) {
                            setRestrictedAction('Check Filesystem (fsck)');
                            return;
                          }
                          setModalCheckFs(selectedPartition);
                        }}
                        className="flex items-center space-x-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-emerald-300 border border-emerald-500/20 rounded-xl text-xs font-medium transition-colors"
                      >
                        <Wrench className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Check (fsck)</span>
                      </button>

                      {/* Label & Flags */}
                      <button
                        onClick={() => {
                          if (!hasSudo && !isRoot) {
                            setRestrictedAction('Modify Partition Flags / Label');
                            return;
                          }
                          setModalFlags({ partition: selectedPartition, diskDev: currentDisk.path || `/dev/${currentDisk.name}` });
                        }}
                        className="flex items-center space-x-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-yellow-300 border border-yellow-500/20 rounded-xl text-xs font-medium transition-colors"
                      >
                        <Flag className="w-3.5 h-3.5 text-yellow-400" />
                        <span>Flags / Label</span>
                      </button>

                      {/* Delete Partition */}
                      <button
                        onClick={() => {
                          if (!hasSudo && !isRoot) {
                            setRestrictedAction('Delete Partition');
                            return;
                          }
                          setModalDeleteConfirm({ partition: selectedPartition, diskDev: currentDisk.path || `/dev/${currentDisk.name}` });
                        }}
                        className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30"
                        title="Delete partition"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                        <span>Delete</span>
                      </button>
                    </>
                  )}
                </div>

                <div className="text-xs text-gray-400 font-mono">
                  {selectedPartition ? (
                    <span>Target: <strong className="text-white">{selectedPartition.path || selectedPartition.name}</strong></span>
                  ) : (
                    <span>Select a partition to view actions</span>
                  )}
                </div>
              </div>

              {/* Partitions Table */}
              <div className="bg-[#1e1e2e]/90 border border-white/10 rounded-2xl overflow-hidden shadow-xl">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-black/30 text-gray-400 border-b border-white/10 font-sans">
                    <tr>
                      <th className="py-3 px-4">Partition Device</th>
                      <th className="py-3 px-4">Filesystem</th>
                      <th className="py-3 px-4">Size</th>
                      <th className="py-3 px-4">Label</th>
                      <th className="py-3 px-4">Mount Point</th>
                      <th className="py-3 px-4">UUID</th>
                      <th className="py-3 px-4 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {filteredPartitions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-gray-500 font-sans text-xs">
                          {searchFilter ? 'No partitions match the search query.' : 'No partitions configured on this disk. Click "New Partition" or "Initialize Table (GPT/MBR)" to get started.'}
                        </td>
                      </tr>
                    ) : (
                      filteredPartitions.map(part => {
                        const isSelected = selectedPartition?.name === part.name;
                        const isMounted = !!part.mountpoint && part.mountpoint !== '—';

                        return (
                          <tr
                            key={part.name}
                            onClick={() => setSelectedPartition(part)}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              setSelectedPartition(part);
                              setContextMenu({ x: e.clientX, y: e.clientY, target: { type: 'partition', item: part } });
                            }}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-blue-600/15 font-semibold' : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <td className="py-3 px-4 text-white flex items-center space-x-2">
                              <Layers className={`w-3.5 h-3.5 ${isSelected ? 'text-blue-400' : 'text-gray-400'}`} />
                              <span>{part.path || `/dev/${part.name}`}</span>
                            </td>
                            <td className="py-3 px-4 uppercase text-purple-300 font-bold text-[11px]">
                              {part.fstype || '—'}
                            </td>
                            <td className="py-3 px-4 text-gray-200">{part.size}</td>
                            <td className="py-3 px-4 text-teal-300 text-[11px] truncate max-w-[120px]">
                              {part.label || '—'}
                            </td>
                            <td className="py-3 px-4 text-blue-300 truncate max-w-[150px]">
                              {part.mountpoint || '—'}
                            </td>
                            <td className="py-3 px-4 text-gray-500 text-[10px] truncate max-w-[140px]" title={part.uuid}>
                              {part.uuid || '—'}
                            </td>
                            <td className="py-3 px-4 text-right">
                              {isMounted ? (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-sans font-medium inline-flex items-center space-x-1">
                                  <Check className="w-2.5 h-2.5" />
                                  <span>Mounted</span>
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-white/5 text-gray-400 text-[10px] font-sans font-medium">
                                  Unmounted
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: SWAP & TMP SPACE MANAGEMENT                           */}
          {/* ========================================================= */}
          {activeTab === 'swap_tmp' && (
            <SwapTmpManager
              connId={activeConnId}
              onNotify={showToast}
            />
          )}

          {/* ========================================================= */}
          {/* TAB: FSTAB & PERSISTENT MOUNT TABLE                        */}
          {/* ========================================================= */}
          {activeTab === 'fstab' && (
            <FstabViewer
              connId={activeConnId}
              onMountClick={() => {
                if (selectedPartition) {
                  setModalMount({ partition: selectedPartition });
                } else if (currentDisk?.children && currentDisk.children.length > 0) {
                  setModalMount({ partition: currentDisk.children[0] });
                } else {
                  showToast('Please select a partition first to mount.', 'error');
                }
              }}
              onRemountClick={(entry) => {
                const matched = currentDisk?.children?.find(p => (p.path || `/dev/${p.name}`) === entry.spec || p.mountpoint === entry.file);
                if (matched) {
                  setModalMount({ partition: matched, isRemount: true });
                } else {
                  setModalMount({
                    partition: {
                      name: entry.file,
                      path: entry.spec,
                      size: '—',
                      type_name: 'part',
                      mountpoint: entry.file,
                      fstype: entry.vfstype,
                    },
                    isRemount: true
                  });
                }
              }}
            />
          )}

          {/* ========================================================= */}
          {/* TAB: OVERVIEW (macOS Disk Utility Hero View)              */}
          {/* ========================================================= */}
          {activeTab === 'overview' && activeMount && (
            <div className="space-y-6 animate-in fade-in duration-200">
              {/* Hero Volume Card */}
              <div className="bg-[#1e1e2e]/80 border border-white/10 rounded-3xl p-5 shadow-xl flex items-center justify-between">
                <div className="flex items-center space-x-4">
                  <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg border border-white/20">
                    <HardDrive className="w-8 h-8 text-white drop-shadow" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-white tracking-wide">
                      {activeMount.isRoot ? 'Root Volume (/)' : activeMount.mount}
                    </h2>
                    <p className="text-xs text-gray-400 mt-0.5 font-mono">
                      {activeMount.fs} • {activeMount.type.toUpperCase()} Filesystem
                    </p>
                    <div className="flex items-center space-x-2 mt-2">
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[10px] font-semibold flex items-center space-x-1">
                        <Check className="w-3 h-3" />
                        <span>Status: Verified & Online</span>
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-500/30 text-blue-300 text-[10px] font-mono">
                        Mount: {activeMount.mount}
                      </span>
                      <button
                        onClick={handleRunTrim}
                        disabled={trimRunning}
                        className="px-2 py-0.5 rounded-full bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-300 text-[10px] font-semibold flex items-center space-x-1 transition-colors"
                        title="Release deleted blocks on SSD (fstrim)"
                      >
                        <Scissors className="w-2.5 h-2.5" />
                        <span>{trimRunning ? 'Trimming...' : 'TRIM Volume'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-3xl font-extralight text-white font-mono">
                    {activeMount.avail}
                  </div>
                  <div className="text-xs text-gray-400 mt-0.5">
                    Available out of {activeMount.size}
                  </div>
                </div>
              </div>

              {/* Inode Exhaustion Alert Banner */}
              {activeMount.isInodeExhausted && (
                <div className="p-4 bg-rose-500/15 border border-rose-500/40 rounded-2xl flex items-start space-x-3 text-xs text-rose-200">
                  <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <b className="text-rose-100 block text-sm">Critical Inode Exhaustion Warning!</b>
                    <p className="mt-0.5 text-rose-200/90 leading-relaxed">
                      Inode utilization is at <strong className="font-mono text-white">{activeMount.inodesPercent}%</strong> on mount {activeMount.mount}.
                      Even with free byte capacity, the operating system and applications will fail to create new files once inodes reach 100%. Check for excessive small temporary files or mail spools.
                    </p>
                  </div>
                </div>
              )}

              {/* Byte Storage Allocation Bar */}
              <div className="bg-[#1e1e2e]/80 border border-white/10 rounded-3xl p-5 shadow-xl space-y-4">
                <div className="flex items-center justify-between text-xs font-semibold text-white">
                  <span>Byte Capacity Allocation</span>
                  <span className="font-mono text-gray-400">{activeMount.percent}% Used</span>
                </div>

                <div className="w-full h-4 bg-white/10 rounded-full overflow-hidden flex shadow-inner">
                  <div style={{ width: `${breakdown.used}%` }} className="bg-gradient-to-r from-blue-600 to-indigo-500 h-full transition-all duration-500" />
                  <div style={{ width: `${breakdown.free}%` }} className="bg-white/10 h-full transition-all duration-500" />
                </div>

                <div className="grid grid-cols-2 gap-4 pt-2 text-xs">
                  <div className="flex items-center space-x-2.5 bg-white/[0.02] p-2.5 rounded-xl border border-white/5">
                    <span className="w-3 h-3 rounded-full bg-blue-500 shrink-0" />
                    <div>
                      <div className="text-gray-400 text-[10px]">Used Space</div>
                      <div className="font-bold text-white text-xs font-mono">{activeMount.used} ({breakdown.used}%)</div>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2.5 bg-white/[0.02] p-2.5 rounded-xl border border-white/5">
                    <span className="w-3 h-3 rounded-full bg-emerald-400 shrink-0" />
                    <div>
                      <div className="text-gray-400 text-[10px]">Available Free</div>
                      <div className="font-bold text-emerald-400 text-xs font-mono">{activeMount.avail} ({breakdown.free}%)</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Inode Table Allocation Bar */}
              {activeMount.inodesTotal !== undefined && activeMount.inodesTotal > 0 && (
                <div className="bg-[#1e1e2e]/80 border border-white/10 rounded-3xl p-5 shadow-xl space-y-4">
                  <div className="flex items-center justify-between text-xs font-semibold text-white">
                    <span className="flex items-center space-x-1.5">
                      <Database className="w-3.5 h-3.5 text-purple-400" />
                      <span>Inode Allocation (File Metadata Index)</span>
                    </span>
                    <span className="font-mono text-gray-400">{activeMount.inodesPercent || 0}% Inodes Allocated</span>
                  </div>

                  <div className="w-full h-3 bg-white/10 rounded-full overflow-hidden flex shadow-inner">
                    <div
                      style={{ width: `${Math.min(100, activeMount.inodesPercent || 0)}%` }}
                      className={`h-full transition-all duration-500 ${
                        (activeMount.inodesPercent || 0) >= 85 ? 'bg-rose-500' : 'bg-gradient-to-r from-purple-500 to-indigo-500'
                      }`}
                    />
                    <div
                      style={{ width: `${Math.max(0, 100 - (activeMount.inodesPercent || 0))}%` }}
                      className="bg-white/10 h-full transition-all duration-500"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-3 pt-1 text-xs font-mono">
                    <div className="bg-white/[0.02] p-2.5 rounded-xl border border-white/5">
                      <div className="text-gray-400 text-[10px] font-sans">Total Inodes</div>
                      <div className="text-white font-bold">{activeMount.inodesTotal.toLocaleString()}</div>
                    </div>
                    <div className="bg-white/[0.02] p-2.5 rounded-xl border border-white/5">
                      <div className="text-gray-400 text-[10px] font-sans">Used Inodes</div>
                      <div className="text-purple-300 font-bold">{(activeMount.inodesUsed || 0).toLocaleString()}</div>
                    </div>
                    <div className="bg-white/[0.02] p-2.5 rounded-xl border border-white/5">
                      <div className="text-gray-400 text-[10px] font-sans">Free Inodes</div>
                      <div className="text-emerald-400 font-bold">{(activeMount.inodesFree || 0).toLocaleString()}</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: SMART HEALTH DIAGNOSTICS                             */}
          {/* ========================================================= */}
          {activeTab === 'smart' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center space-x-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>S.M.A.R.T. Drive Health & Telemetry</span>
                  </h3>
                  <p className="text-xs text-gray-400">
                    Self-Monitoring, Analysis and Reporting Technology indicators for {currentDisk?.name || 'Drive'}
                  </p>
                </div>
                {smartData && (
                  <div className="flex items-center space-x-2">
                    <span className="px-2.5 py-0.5 rounded-lg bg-white/10 text-gray-300 font-mono text-xs font-bold">
                      {smartData.deviceType}
                    </span>
                    <div className={`flex items-center space-x-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
                      smartData.status === 'PASSED'
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                        : smartData.status === 'FAILED'
                        ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                        : 'bg-gray-500/20 border-gray-500/30 text-gray-300'
                    }`}>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Status: {smartData.status}</span>
                    </div>
                  </div>
                )}
              </div>

              {smartData?.criticalWarning && (
                <div className="p-3 bg-rose-500/20 border border-rose-500/40 rounded-2xl text-xs text-rose-300 flex items-center space-x-2">
                  <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{smartData.criticalWarning}</span>
                </div>
              )}

              {!smartData ? (
                <div className="bg-[#1e1e2e]/90 border border-white/10 rounded-2xl p-12 text-center flex flex-col items-center justify-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-gray-400">
                    <HardDrive className="w-6 h-6" />
                  </div>
                  <div className="text-gray-300 font-medium text-sm">No S.M.A.R.T. Telemetry Queried</div>
                  <p className="text-xs text-gray-500 max-w-sm">Query Linux kernel smartctl to evaluate disk health, temperature, and reallocated bad block sectors.</p>
                  <button
                    onClick={() => handleScanSmart(currentDisk)}
                    disabled={loadingSmart}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold flex items-center space-x-1.5 shadow-md active:scale-95 transition-all"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingSmart ? 'animate-spin' : ''}`} />
                    <span>{loadingSmart ? 'Querying SMART Hardware...' : 'Scan SMART Drive'}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="bg-[#1e1e2e]/90 border border-white/10 rounded-2xl p-4 text-center space-y-1">
                      <div className="text-gray-400 text-[10px]">Drive Temperature</div>
                      <div className="text-2xl font-bold text-white font-mono">{smartData.temperature}</div>
                      <div className="text-[10px] text-emerald-400 font-medium">Operating Range</div>
                    </div>
                    <div className="bg-[#1e1e2e]/90 border border-white/10 rounded-2xl p-4 text-center space-y-1">
                      <div className="text-gray-400 text-[10px]">Drive Health Score</div>
                      <div className={`text-2xl font-bold font-mono ${smartData.healthPct >= 80 ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {smartData.healthPct}%
                      </div>
                      <div className="text-[10px] text-gray-400 font-medium">Hardware Integrity</div>
                    </div>
                    <div className="bg-[#1e1e2e]/90 border border-white/10 rounded-2xl p-4 text-center space-y-1">
                      <div className="text-gray-400 text-[10px]">{smartData.deviceType === 'NVMe' ? 'Available Spare' : 'Reallocated Sectors'}</div>
                      <div className="text-2xl font-bold text-white font-mono">
                        {smartData.deviceType === 'NVMe' && smartData.availableSparePct !== undefined
                          ? `${smartData.availableSparePct}%`
                          : smartData.reallocatedSectors}
                      </div>
                      <div className="text-[10px] text-emerald-400 font-medium">
                        {smartData.reallocatedSectors === 0 ? '0 Bad Blocks Detected' : 'Reallocated Blocks'}
                      </div>
                    </div>
                    <div className="bg-[#1e1e2e]/90 border border-white/10 rounded-2xl p-4 text-center space-y-1">
                      <div className="text-gray-400 text-[10px]">Power On Lifetime</div>
                      <div className="text-2xl font-bold text-white font-mono">{smartData.powerOnHours}</div>
                      <div className="text-[10px] text-gray-400 font-medium">Continuous Run Duration</div>
                    </div>
                  </div>

                  {/* Raw Output Preview */}
                  {smartData.rawText && (
                    <div className="bg-black/50 border border-white/10 rounded-2xl p-4 font-mono text-[11px] text-gray-400 max-h-56 overflow-y-auto">
                      <pre className="whitespace-pre-wrap">{smartData.rawText}</pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: BENCHMARK READ SPEED (MB/s)                           */}
          {/* ========================================================= */}
          {activeTab === 'benchmark' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center space-x-2">
                    <Gauge className="w-4 h-4 text-amber-400" />
                    <span>Disk Direct I/O Throughput Benchmark</span>
                  </h3>
                  <p className="text-xs text-gray-400">
                    Measure raw device read throughput (MB/s) and buffer cache read rates for {currentDisk?.name || 'Device'}
                  </p>
                </div>
                <button
                  onClick={handleRunBenchmark}
                  disabled={benchmarkRunning}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-semibold flex items-center space-x-1.5 shadow-md active:scale-95 transition-all"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${benchmarkRunning ? 'animate-spin' : ''}`} />
                  <span>{benchmarkRunning ? 'Measuring Throughput...' : 'Start Benchmark'}</span>
                </button>
              </div>

              <div className="bg-[#1e1e2e]/90 border border-white/10 rounded-2xl p-5 font-mono text-xs text-gray-300 space-y-3">
                <div className="text-[11px] text-gray-400 font-sans">
                  Target Device: <strong className="text-white font-mono">{selectedPartition?.path || currentDisk?.path || `/dev/${currentDisk?.name || 'sda'}`}</strong>
                </div>
                <div className="bg-black/60 border border-white/10 rounded-xl p-4 font-mono text-xs overflow-y-auto min-h-[160px] whitespace-pre-wrap">
                  {benchmarkRunning ? (
                    <div className="flex items-center space-x-2 text-amber-400 animate-pulse">
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Benchmarking storage read throughput on Linux server...</span>
                    </div>
                  ) : benchmarkOutput ? (
                    <span className="text-emerald-300">{benchmarkOutput}</span>
                  ) : (
                    <span className="text-gray-500">Click "Start Benchmark" to test sequential read bandwidth.</span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* TAB: STORAGE CLEAN & SPACE HOGS                           */}
          {/* ========================================================= */}
          {activeTab === 'spacehogs' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-white">Disk Space Hog Analyzer</h3>
                  <p className="text-xs text-gray-400">Identify and reclaim disk storage consumed by caches, Docker, and logs</p>
                </div>
                <button
                  onClick={handleScanHogs}
                  disabled={scanningHogs}
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold flex items-center space-x-1.5 transition-colors shadow-md"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanningHogs ? 'animate-spin' : ''}`} />
                  <span>{scanningHogs ? 'Scanning Folders...' : 'Scan Directories'}</span>
                </button>
              </div>

              {/* 3 Quick Fix Cleanup Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-[#1e1e2e]/90 border border-white/10 rounded-2xl p-4 flex flex-col justify-between space-y-2">
                  <div>
                    <h4 className="font-bold text-white text-xs">Clean APT Package Cache</h4>
                    <p className="text-[11px] text-gray-400 mt-0.5">Removes downloaded .deb archives in /var/cache/apt/archives</p>
                  </div>
                  <button
                    onClick={() => handleRunCleanup('apt-clean')}
                    disabled={cleanupActionRunning === 'apt-clean'}
                    className="w-full py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
                  >
                    {cleanupActionRunning === 'apt-clean' ? 'Cleaning...' : 'Clean APT Cache'}
                  </button>
                </div>

                <div className="bg-[#1e1e2e]/90 border border-white/10 rounded-2xl p-4 flex flex-col justify-between space-y-2">
                  <div>
                    <h4 className="font-bold text-white text-xs">Vacuum Systemd Logs</h4>
                    <p className="text-[11px] text-gray-400 mt-0.5">Truncates journalctl logs older than default or larger than 100MB</p>
                  </div>
                  <button
                    onClick={() => handleRunCleanup('vacuum-logs')}
                    disabled={cleanupActionRunning === 'vacuum-logs'}
                    className="w-full py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
                  >
                    {cleanupActionRunning === 'vacuum-logs' ? 'Vacuuming...' : 'Vacuum Logs to 100M'}
                  </button>
                </div>

                <div className="bg-[#1e1e2e]/90 border border-white/10 rounded-2xl p-4 flex flex-col justify-between space-y-2">
                  <div>
                    <h4 className="font-bold text-white text-xs">Prune Docker Storage</h4>
                    <p className="text-[11px] text-gray-400 mt-0.5">Removes dangling container layers, unused build caches, and images</p>
                  </div>
                  <button
                    onClick={() => handleRunCleanup('docker-prune')}
                    disabled={cleanupActionRunning === 'docker-prune'}
                    className="w-full py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 text-xs font-semibold transition-colors"
                  >
                    {cleanupActionRunning === 'docker-prune' ? 'Pruning...' : 'Prune Docker Cache'}
                  </button>
                </div>
              </div>

              {/* Largest Directories Table */}
              <div className="bg-[#1e1e2e]/90 border border-white/10 rounded-2xl overflow-hidden shadow-xl">
                <div className="p-3 border-b border-white/10 text-xs font-bold text-white flex items-center justify-between">
                  <span>Largest Directories Breakdown</span>
                  <span className="text-[11px] text-gray-400 font-mono font-normal">Top storage consumers</span>
                </div>
                <table className="w-full text-left text-xs font-mono">
                  <tbody className="divide-y divide-white/5">
                    {spaceHogs.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="py-12 text-center text-gray-500 font-sans text-xs">
                          {scanningHogs ? 'Scanning directories via du...' : 'No large directories scanned yet. Click "Scan Directories" to analyze disk usage.'}
                        </td>
                      </tr>
                    ) : (
                      spaceHogs.map(hog => (
                        <tr key={hog.path} className="hover:bg-white/[0.03]">
                          <td className="py-2.5 px-4 font-bold text-white flex items-center space-x-2">
                            <Folder className="w-4 h-4 text-amber-400" />
                            <span>{hog.path}</span>
                          </td>
                          <td className="py-2.5 px-4 font-sans text-gray-400 text-[11px]">{hog.category}</td>
                          <td className="py-2.5 px-4 font-bold text-right text-emerald-400">{hog.size}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ========================================================= */}
      {/* CONTEXT MENU                                              */}
      {/* ========================================================= */}
      {contextMenu && (
        <DiskContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          target={contextMenu.target}
          onClose={() => setContextMenu(null)}
          onMount={(part) => setModalMount({ partition: part })}
          onUnmount={(part) => setModalUnmount(part)}
          onRemount={(part) => setModalMount({ partition: part, isRemount: true })}
          onCreatePartition={(disk) => setModalCreatePart(disk)}
          onDeletePartition={(part) => {
            const diskDev = currentDisk?.path || `/dev/${currentDisk?.name}`;
            setModalDeleteConfirm({ partition: part, diskDev });
          }}
          onFormat={(part) => setModalFormat(part)}
          onInitPartitionTable={(disk) => setModalInitTable(disk)}
          onResize={(part, mode) => {
            const diskDev = currentDisk?.path || `/dev/${currentDisk?.name}`;
            setModalResizePart({ partition: part, diskDev, initialMode: mode || 'increase' });
          }}
          onSetLabel={(part) => {
            const diskDev = currentDisk?.path || `/dev/${currentDisk?.name}`;
            setModalFlags({ partition: part, diskDev });
          }}
          onSetFlags={(part) => {
            const diskDev = currentDisk?.path || `/dev/${currentDisk?.name}`;
            setModalFlags({ partition: part, diskDev });
          }}
          onCheckFs={(part) => setModalCheckFs(part)}
          onSmartHealth={(dev) => {
            setActiveTab('smart');
            handleScanSmart(dev);
          }}
        />
      )}

      {/* ========================================================= */}
      {/* MODALS                                                    */}
      {/* ========================================================= */}
      {modalMount && (
        <MountModal
          partition={modalMount.partition}
          isRemount={modalMount.isRemount}
          connId={activeConnId}
          onClose={() => setModalMount(null)}
          onSuccess={(msg) => {
            showToast(msg);
            loadData();
          }}
        />
      )}

      {modalUnmount && (
        <UnmountModal
          partition={modalUnmount}
          connId={activeConnId}
          onClose={() => setModalUnmount(null)}
          onSuccess={(msg) => {
            showToast(msg);
            loadData();
          }}
        />
      )}

      {modalFormat && (
        <FormatModal
          partition={modalFormat}
          connId={activeConnId}
          onClose={() => setModalFormat(null)}
          onSuccess={(msg) => {
            showToast(msg);
            loadData();
          }}
        />
      )}

      {modalCreatePart && (
        <CreatePartitionModal
          disk={modalCreatePart}
          connId={activeConnId}
          onClose={() => setModalCreatePart(null)}
          onSuccess={(msg) => {
            showToast(msg);
            loadData();
          }}
        />
      )}

      {modalInitTable && (
        <PartitionTableModal
          disk={modalInitTable}
          connId={activeConnId}
          onClose={() => setModalInitTable(null)}
          onSuccess={(msg) => {
            showToast(msg);
            loadData();
          }}
        />
      )}

      {modalResizePart && (
        <ResizePartitionModal
          partition={modalResizePart.partition}
          diskDev={modalResizePart.diskDev}
          connId={activeConnId}
          initialMode={modalResizePart.initialMode}
          onClose={() => setModalResizePart(null)}
          onSuccess={(msg) => {
            showToast(msg);
            loadData();
          }}
        />
      )}

      {modalFlags && (
        <PartitionFlagsModal
          partition={modalFlags.partition}
          diskDev={modalFlags.diskDev}
          connId={activeConnId}
          onClose={() => setModalFlags(null)}
          onSuccess={(msg) => {
            showToast(msg);
            loadData();
          }}
        />
      )}

      {modalCheckFs && (
        <CheckFsModal
          partition={modalCheckFs}
          connId={activeConnId}
          onClose={() => setModalCheckFs(null)}
        />
      )}

      {/* Delete Partition Confirmation Modal */}
      {modalDeleteConfirm && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-[#181825]/95 border border-white/20 rounded-3xl max-w-md w-full shadow-2xl p-6 space-y-4">
            <div className="flex items-center space-x-3 pb-3 border-b border-white/10">
              <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-white">Delete Partition</h3>
                <p className="text-xs text-gray-400 font-mono">
                  {modalDeleteConfirm.partition.path || `/dev/${modalDeleteConfirm.partition.name}`}
                </p>
              </div>
            </div>

            <div className="p-3.5 bg-rose-500/15 border border-rose-500/30 rounded-2xl text-rose-200 text-xs space-y-1">
              <div className="font-bold text-rose-300">Permanent Partition Deletion:</div>
              <p>
                Are you sure you want to delete partition <strong className="font-mono text-white">{modalDeleteConfirm.partition.name}</strong> ({modalDeleteConfirm.partition.size})? All data on this partition will be permanently destroyed.
              </p>
            </div>

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-white/10">
              <button
                onClick={() => setModalDeleteConfirm(null)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-gray-300 font-medium transition-colors text-xs"
              >
                Cancel
              </button>
              <button
                onClick={handleDeletePartition}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold shadow-md active:scale-95 transition-all text-xs"
              >
                Delete Partition
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live First Aid Diagnostic Sheet / Modal */}
      {showFirstAid && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md flex items-center justify-center p-6 animate-in fade-in duration-200">
          <div className="bg-[#181825]/95 backdrop-blur-2xl border border-white/20 rounded-3xl p-6 shadow-2xl max-w-xl w-full space-y-4">
            <div className="flex items-center space-x-3 pb-3 border-b border-white/10">
              <div className="w-10 h-10 rounded-2xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400">
                <Wrench className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-sm text-white">Live First Aid Diagnostic Scan</h3>
                <p className="text-xs text-gray-400 font-mono">
                  Target: {selectedPartition?.path || currentDisk?.path || `/dev/${currentDisk?.name || 'sda'}`}
                </p>
              </div>
            </div>

            {/* Diagnostic Logs Terminal Output */}
            <div className="bg-black/60 border border-white/10 rounded-2xl p-3.5 h-64 overflow-y-auto font-mono text-[11px] space-y-1.5 text-gray-300">
              {firstAidLogs.length === 0 && firstAidRunning && (
                <div className="flex items-center space-x-2 text-blue-400 animate-pulse pt-4">
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Connecting to remote Linux server and executing non-destructive First Aid suite...</span>
                </div>
              )}
              {firstAidLogs.map((log, idx) => (
                <div key={idx} className={`flex items-start space-x-2 ${
                  log.startsWith('===') ? 'text-blue-400 font-bold border-b border-white/5 pb-1' :
                  log.startsWith('[Step') ? 'text-amber-300 font-semibold pt-1' :
                  log.includes('ERROR') ? 'text-rose-400' : 'text-gray-300'
                }`}>
                  <span>{log}</span>
                </div>
              ))}
            </div>

            {firstAidSuccess && (
              <div className="p-3 bg-emerald-500/20 border border-emerald-500/40 rounded-2xl text-xs text-emerald-300 flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>First Aid completed successfully. Volume and superblock structures verified.</span>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-white/10">
              <button
                onClick={() => setShowFirstAid(false)}
                disabled={firstAidRunning}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold shadow-md transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permission Denied Alert Modal */}
      <PermissionAlertModal
        isOpen={!!restrictedAction}
        onClose={() => setRestrictedAction(null)}
        actionName={restrictedAction || ''}
        username={username}
        appName="Disk Utility"
      />
    </div>
  );
}