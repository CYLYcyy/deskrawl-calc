using System.Collections.Generic;
using System.Linq;
using System.Windows;
using DeskrawlLab.App.Services;

namespace DeskrawlLab.App.Views;

/// <summary>让用户选「存档里的哪个角色」。只有一个可选时直接选中它。</summary>
public partial class ImportDialog : Window
{
    public int SelectedIndex { get; private set; } = -1;

    private readonly List<SaveReader.SlotInfo> _slots;

    public ImportDialog(string path, List<SaveReader.SlotInfo> slots)
    {
        InitializeComponent();
        _slots = slots;
        PathText.Text = path;
        var view = slots.Select(s =>
            $"第 {s.Index + 1} 槽 · {(string.IsNullOrEmpty(s.Hero) ? "未知职业" : s.Hero)} · {s.Level} 级"
            + (string.IsNullOrEmpty(s.PlayerName) ? "" : $" · {s.PlayerName}")).ToList();
        SlotList.ItemsSource = view;
        var first = slots.FindIndex(s => s.Level > 0);
        SlotList.SelectedIndex = first >= 0 ? first : 0;
    }

    private void Ok_Click(object sender, RoutedEventArgs e)
    {
        SelectedIndex = SlotList.SelectedIndex;
        if (SelectedIndex < 0 || SelectedIndex >= _slots.Count || _slots[SelectedIndex].Level <= 0)
        {
            MessageBox.Show(this, "这个槽位是空的，换一个。", "没有角色", MessageBoxButton.OK, MessageBoxImage.Information);
            return;
        }
        DialogResult = true;
    }

    private void Cancel_Click(object sender, RoutedEventArgs e) => DialogResult = false;
}
