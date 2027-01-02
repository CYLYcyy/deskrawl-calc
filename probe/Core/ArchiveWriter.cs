using System;
using System.Collections.Concurrent;
using System.IO;
using System.Text;
using System.Threading;

namespace DeskrawlProbe.Core
{
    /// <summary>单个归档的追加写入线程；热键/原调用方只做非阻塞入队。</summary>
    internal sealed class ArchiveWriter : IDisposable
    {
        private readonly BlockingCollection<(byte Stream, string Line)> _queue =
            new BlockingCollection<(byte, string)>(new ConcurrentQueue<(byte, string)>(), 8192);

        private readonly object _gate = new object();
        private readonly StreamWriter _events;
        private readonly StreamWriter _snapshots;
        private readonly StreamWriter _observations;
        private readonly Thread _thread;
        private bool _sealed;
        private long _eventLines;
        private long _snapshotLines;
        private long _observationLines;
        private int _droppedEvents;
        private int _droppedSnapshots;
        private int _droppedObservations;
        private int _errors;
        private volatile string _lastError;

        public long EventLines => Interlocked.Read(ref _eventLines);
        public long SnapshotLines => Interlocked.Read(ref _snapshotLines);
        public long ObservationLines => Interlocked.Read(ref _observationLines);
        public int Dropped => Volatile.Read(ref _droppedEvents) + Volatile.Read(ref _droppedSnapshots) + Volatile.Read(ref _droppedObservations);
        public int EventDropped => Volatile.Read(ref _droppedEvents);
        public int SnapshotDropped => Volatile.Read(ref _droppedSnapshots);
        public int ObservationDropped => Volatile.Read(ref _droppedObservations);
        public int Errors => Volatile.Read(ref _errors);
        public string LastError => _lastError;

        public ArchiveWriter(string directory)
        {
            Directory.CreateDirectory(directory);
            var utf8 = new UTF8Encoding(false);
            _events = new StreamWriter(Path.Combine(directory, "events.jsonl"), false, utf8, 8192) { NewLine = "\n" };
            try
            {
                _snapshots = new StreamWriter(Path.Combine(directory, "snapshots.jsonl"), false, utf8, 8192) { NewLine = "\n" };
                _observations = new StreamWriter(Path.Combine(directory, "observations.jsonl"), false, utf8, 8192) { NewLine = "\n" };
            }
            catch
            {
                _events.Dispose();
                try { _snapshots?.Dispose(); } catch { }
                throw;
            }
            _thread = new Thread(WriterLoop)
            {
                IsBackground = true,
                Name = "DeskrawlProbe.ArchiveWriter"
            };
            _thread.Start();
        }

        public long NextSeq() => Interlocked.Increment(ref _sequence);
        private long _sequence = -1;

        public bool TryAddEvent(string json) => TryAdd(0, json);
        public bool TryAddSnapshot(string json) => TryAdd(1, json);
        public bool TryAddObservation(string json) => TryAdd(2, json);

        private bool TryAdd(byte stream, string line)
        {
            lock (_gate)
            {
                if (_sealed) return false;
                if (_queue.TryAdd((stream, line))) return true;
                if (stream == 0) Interlocked.Increment(ref _droppedEvents);
                else if (stream == 1) Interlocked.Increment(ref _droppedSnapshots);
                else Interlocked.Increment(ref _droppedObservations);
                return false;
            }
        }

        /// <summary>把封存行排在已接受事件之后，然后等写线程排空。</summary>
        public void Seal(string sealLine)
        {
            lock (_gate)
            {
                if (_sealed) return;
                _sealed = true;
                if (!_queue.TryAdd((0, sealLine))) Interlocked.Increment(ref _droppedEvents);
                _queue.CompleteAdding();
            }
            if (Thread.CurrentThread != _thread) _thread.Join(8000);
        }

        private void WriterLoop()
        {
            try
            {
                long writes = 0;
                foreach (var item in _queue.GetConsumingEnumerable())
                {
                    try
                    {
                        if (item.Stream == 0)
                        {
                            _events.WriteLine(item.Line);
                            Interlocked.Increment(ref _eventLines);
                        }
                        else if (item.Stream == 1)
                        {
                            _snapshots.WriteLine(item.Line);
                            Interlocked.Increment(ref _snapshotLines);
                        }
                        else
                        {
                            _observations.WriteLine(item.Line);
                            Interlocked.Increment(ref _observationLines);
                        }
                        writes++;
                        if ((writes & 7) == 0 || _queue.Count == 0)
                        {
                            _events.Flush();
                            _snapshots.Flush();
                            _observations.Flush();
                        }
                    }
                    catch (Exception ex)
                    {
                        Interlocked.Increment(ref _errors);
                        _lastError = ex.GetType().Name + ": " + ex.Message;
                    }
                }
            }
            catch (Exception ex)
            {
                Interlocked.Increment(ref _errors);
                _lastError = ex.GetType().Name + ": " + ex.Message;
            }
            finally
            {
                try { _events.Flush(); _events.Dispose(); } catch { }
                try { _snapshots.Flush(); _snapshots.Dispose(); } catch { }
                try { _observations.Flush(); _observations.Dispose(); } catch { }
            }
        }

        public void Dispose()
        {
            lock (_gate)
            {
                if (!_sealed)
                {
                    _sealed = true;
                    _queue.CompleteAdding();
                }
            }
            if (Thread.CurrentThread != _thread) _thread.Join(8000);
        }
    }
}
